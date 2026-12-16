import { randomBytes, createHash } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Prisma } from './generated/client.js';

export const connect = (connectionString: string) =>
  new PrismaClient({ adapter: new PrismaPg({ connectionString, max: 5 }) });
const now = () => Math.floor(Date.now() / 1000);
type Tx = Prisma.TransactionClient;
type Identity = {
  sub: string;
  email: string;
  hd?: string;
  name?: string | null;
  picture?: string | null;
};
type Actor = { id: number; sid: string; admin: boolean };
function requireAccess(ok: unknown, status = 403): asserts ok {
  if (!ok) throw Object.assign(new Error('Denied'), { status });
}
async function account(tx: Tx, sid: string, owner: string) {
  const row = await tx.session.findUnique({ where: { hash: sid }, include: { user: true } });
  if (
    !row ||
    row.expires <= now() ||
    row.user.status === 'blocked' ||
    (row.user.admin && row.user.email !== owner)
  )
    return;
  return { ...row.user, sid };
}
function log(tx: Tx, actor: number, action: string, target?: number) {
  return tx.auditEvent.create({ data: { actor, action, target, at: now() } });
}

export class PostgresStore {
  private readonly owner: string;
  constructor(
    private readonly db: PrismaClient,
    owner: string,
  ) {
    this.owner = owner.trim().toLowerCase();
    requireAccess(this.owner);
  }
  signInLocal() {
    requireAccess(this.owner === 'owner@hollyplay.invalid');
    return this.issue({ sub: 'local:owner', email: this.owner, name: 'Owner' }, true);
  }
  async signIn(identity: Identity) {
    return this.issue(identity, false);
  }
  private async issue({ sub, email, hd, name = null, picture = null }: Identity, local: boolean) {
    const address = email.toLowerCase(),
      admin = address === this.owner;
    requireAccess(local || !admin || address.endsWith('@gmail.com') || hd);
    return this.db.$transaction(async (tx) => {
      const user = await tx.user.upsert({
        where: { sub },
        update: { email: address, name, picture },
        create: {
          sub,
          email: address,
          name,
          picture,
          admin,
          status: admin ? 'active' : 'pending',
          created: now(),
          profile: randomBytes(16).toString('hex'),
        },
      });
      requireAccess(user.admin === admin && user.status !== 'blocked');
      const value = randomBytes(32).toString('base64url');
      const cutoff = now();
      await tx.session.deleteMany({ where: { expires: { lte: cutoff } } });
      // Clean up expired subscriptions, including orphans from older versions.
      await tx.$executeRaw`DELETE FROM "PushDevice" d WHERE NOT EXISTS (
        SELECT 1 FROM "Session" s WHERE s.hash=d.sid AND s.uid=d.uid AND s.expires > ${cutoff})`;
      await tx.session.create({
        data: {
          uid: user.id,
          hash: createHash('sha256').update(value).digest('hex'),
          expires: now() + 28800,
        },
      });
      await log(tx, user.id, 'login');
      return value;
    });
  }
  user(sid: string) {
    return account(this.db, sid, this.owner);
  }
  pushDevices() {
    // Check expiry at delivery time, even if nobody signs in again.
    return this.db.$queryRaw<{ endpoint: string; auth: string; p256dh: string; lang: string }[]>`
      SELECT d.endpoint, d.auth, d.p256dh, d.lang FROM "PushDevice" d
      JOIN "Session" s ON s.hash=d.sid AND s.uid=d.uid
      JOIN "User" u ON u.id=d.uid
      WHERE s.expires > ${now()} AND u.admin AND u.email=${this.owner} AND u.status='active'`;
  }
  async setPush(user: Actor, endpoint: string, keys?: { auth: string; p256dh: string; lang: string }) {
    return this.db.$transaction(async (tx) => {
      requireAccess(user.admin && (await account(tx, user.sid, this.owner))?.admin);
      if (!keys) return tx.pushDevice.deleteMany({ where: { uid: user.id, endpoint } });
      const data = { ...keys, uid: user.id, sid: user.sid, updated: now() };
      await tx.pushDevice.upsert({ where: { endpoint }, create: { ...data, endpoint }, update: data });
    });
  }
  removeStalePush(endpoint: string, auth: string) {
    return this.db.pushDevice.deleteMany({ where: { endpoint, auth } });
  }
  revoke(hash: string) {
    return this.db.$transaction([
      this.db.pushDevice.deleteMany({ where: { sid: hash } }),
      this.db.session.deleteMany({ where: { hash } }),
    ]);
  }
  otherSessions(user: Actor) {
    return this.db.session.count({
      where: { uid: user.id, hash: { not: user.sid }, expires: { gt: now() } },
    });
  }
  async revokeOthers(user: Actor) {
    await this.db.$transaction(async (tx) => {
      requireAccess((await account(tx, user.sid, this.owner))?.id === user.id, 401);
      await tx.session.deleteMany({ where: { uid: user.id, hash: { not: user.sid } } });
      await tx.pushDevice.deleteMany({ where: { uid: user.id, sid: { not: user.sid } } });
      await log(tx, user.id, 'logout_others');
    });
  }
  users() {
    return this.db.user.findMany({
      where: { admin: false },
      select: { id: true, email: true, name: true, picture: true, status: true, created: true },
      orderBy: { created: 'desc' },
    });
  }
  log(actor: number, action: string, target?: number) {
    return log(this.db, actor, action, target);
  }
  change(actor: Actor, id: number, status: 'blocked' | 'active') {
    return this.db.$transaction(async (tx) => {
      requireAccess(actor.admin && (await account(tx, actor.sid, this.owner))?.admin);
      const result = await tx.user.updateMany({ where: { id, admin: false }, data: { status } });
      requireAccess(result.count === 1);
      if (status === 'blocked') await tx.session.deleteMany({ where: { uid: id } });
      await log(tx, actor.id, status, id);
    });
  }
  async seat() {
    const row = await this.db.seat.findUnique({
      where: { slot: 1 },
      include: { user: { select: { email: true, name: true, picture: true } } },
    });
    return row && { ...row, ...row.user };
  }
  claim(user: Actor, game: string, clean: boolean, previous?: { sid: string; since: number }) {
    return this.db.$transaction(async (tx) => {
      // Serialize even the first claim, when there is no seat row to lock.
      await tx.$executeRaw`LOCK TABLE "Seat" IN SHARE ROW EXCLUSIVE MODE`;
      const current = await account(tx, user.sid, this.owner);
      requireAccess(current?.status === 'active' && current.id === user.id);
      const old = await tx.seat.findUnique({ where: { slot: 1 } });
      const time = now();
      requireAccess(
        !old ||
          (old.sid === previous?.sid &&
            old.since === previous.since &&
            (clean || old.uid === user.id)) ||
          (old.uid === user.id && (old.sid === user.sid || old.until <= time)) ||
          (old.until <= time && clean),
        409,
      );
      const data = { uid: user.id, sid: user.sid, game, since: time, until: time + (clean ? 60 : 600) };
      await tx.seat.upsert({ where: { slot: 1 }, update: data, create: { slot: 1, ...data } });
      await log(tx, user.id, 'claim');
    });
  }
  async renew(sid: string, seconds = 600) {
    return (
      (await this.db.seat.updateMany({ where: { sid }, data: { until: now() + seconds } })).count === 1
    );
  }
  release(sid: string) {
    return this.db.seat.deleteMany({ where: { sid } });
  }
  takeover(user: Actor, previous: string, uid: number) {
    return this.db.$transaction(async (tx) => {
      requireAccess((await account(tx, user.sid, this.owner))?.admin);
      const result = await tx.seat.updateMany({
        where: { sid: previous, uid },
        data: { uid: user.id, sid: user.sid, until: now() + 600 },
      });
      requireAccess(result.count === 1, 409);
      await log(tx, user.id, 'takeover', uid);
    });
  }
  record(uid: number, game: string) {
    const at = now();
    return this.db.playHistory.upsert({
      where: { uid_game: { uid, game } },
      create: { uid, game, at },
      update: { at },
    });
  }
  played(uid: number) {
    return this.db.playHistory.findMany({ where: { uid }, select: { game: true, at: true } });
  }
  ownerPlayed() {
    return this.db.playHistory.findMany({
      where: { user: { admin: true, email: this.owner, status: 'active' } },
      select: { game: true, at: true },
    });
  }
  close() {
    return this.db.$disconnect();
  }
}
