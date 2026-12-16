import type { PostgresStore } from '@hollyplay/database';
import type { Account, Room } from './stream.js';
import { digest } from './identity.js';

export type HostState = { state: string; clients?: number; profile?: string };
export type Pending = { sid: string; key: string; expires: number };
export const profile = (user: Account) => (user.admin ? 'owner' : user.profile);

type Snapshot = {
  user: Account;
  host: HostState;
  row: Awaited<ReturnType<PostgresStore['seat']>>;
  launch: Pending | undefined;
  room: Room | null;
  generation: string;
  time: number;
};

// Decide from a single snapshot. Only the server owns the lock and live room.
export function arbitrate({ user, host, row, launch, room, generation, time }: Snapshot) {
  const leased = !!row && row.until > time;
  const same = row?.uid === user.id;
  const mine = !!row && row.sid === user.sid && (!!launch || (leased && host.state !== 'stopped'));
  const matching = host.profile === profile(user) && (same || (user.admin && !row));
  function conflict() {
    if (room) return 'web';
    if (host.clients) return 'native';
    if (launch && !same) return 'launch';
    if (host.state === 'stopped') return null;
    if (host.state === 'unavailable') return leased && !same ? 'offline' : null;
    if (host.state !== 'running') return 'transition';
    if (host.clients !== 0) return 'checking';
    return matching ? null : 'profile';
  }
  const reason = conflict();
  const canEnd =
    (host.state === 'running' &&
      (user.admin ||
        (matching &&
          (room ? mine && host.clients != null && host.clients <= 1 : host.clients === 0)))) ||
    (host.state === 'stopped' && ((!!launch && (user.admin || same)) || (!!room && user.admin)));
  // Exclude the rolling expiry. A new stream, profile, launch or client count
  // invalidates a confirmation even if the same person reconnected.
  const revision = digest(
    JSON.stringify([
      generation,
      host.state,
      host.profile,
      host.clients,
      row?.sid,
      row?.game,
      row?.since,
      launch?.key,
      room?.sid,
      room?.connectedAt,
    ]),
  );
  return { host, row, room, mine, launch, reason, canEnd: !!canEnd, revision };
}
