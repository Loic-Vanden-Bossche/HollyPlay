import type { Seat } from '../../types';

// Windows stays up between streams. A reservation alone is not a connected player.
export function activityOf(seat?: Seat | null) {
  if (!seat) return 'checking';
  if (seat.state === 'starting' || seat.state === 'stopping') return seat.state;
  if (seat.live) return 'web';
  if (seat.launching) return 'launching';
  if (seat.state === 'stopped') return 'free';
  if (seat.state !== 'running') return 'offline';
  if (seat.clients && seat.clients > 0) return 'native';
  if (seat.clients === null) return 'checking';
  if (seat.player || seat.mine) return 'reserved';
  return 'idle';
}

export function canEndSession(seat: Seat) {
  return seat.canEnd ?? (seat.state === 'running' && (seat.clients !== null || !!seat.live));
}
