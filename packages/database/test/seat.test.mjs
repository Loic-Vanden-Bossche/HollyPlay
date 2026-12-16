import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { connect, PostgresStore } from '../dist/index.js';
test(
  'two competing players cannot acquire the same seat',
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const db = connect(process.env.TEST_DATABASE_URL);
    const store = new PostgresStore(db, 'owner@gmail.com');
    t.after(() => db.$disconnect());
    const previous = await store.seat();
    if (previous) await store.renew(previous.sid, -1);
    const users = await Promise.all(
      ['one', 'two'].map(async (name) => {
        const sid = await store.signIn({ sub: name, email: name + '@example.com' });
        const u = await store.user(createHash('sha256').update(sid).digest('hex'));
        await db.user.update({ where: { id: u.id }, data: { status: 'active' } });
        return u;
      }),
    );
    const claims = await Promise.allSettled(users.map((u) => store.claim(u, '730', true)));
    assert.equal(claims.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(claims.find((r) => r.status === 'rejected').reason.status, 409);
    const seat = await store.seat();
    const other = users.find((u) => u.id !== seat.uid);
    await assert.rejects(store.claim(other, '730', false, seat), { status: 409 });
    await assert.rejects(store.claim(other, '730', true, { ...seat, since: seat.since - 1 }), {
      status: 409,
    });
    await store.renew(seat.sid, -1);
    await assert.rejects(store.claim(other, '730', false), { status: 409 });
    await store.claim(other, '730', true);
    assert.equal((await store.seat()).uid, other.id);
    await store.record(other.id, '730');
    assert.equal((await store.played(other.id))[0].game, '730');
  },
);

test(
  'Push devices are tied to the admin and revoked on sign out',
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const db = connect(process.env.TEST_DATABASE_URL);
    const store = new PostgresStore(db, 'owner@gmail.com');
    t.after(() => db.$disconnect());
    const login = async (email) => {
      const token = await store.signIn({ sub: email, email });
      return store.user(createHash('sha256').update(token).digest('hex'));
    };
    const admin = await login('owner@gmail.com');
    const player = await login('push-test@example.com');
    const url = 'https://fcm.googleapis.com/fake';
    const keys = { auth: 'auth', p256dh: 'key', lang: 'fr' };
    await assert.rejects(store.setPush(player, url, keys));
    await store.setPush(admin, url, keys);
    await store.setPush(admin, url, keys);
    assert.deepEqual(await store.pushDevices(), [{ endpoint: url, ...keys }]);
    await store.removeStalePush(url, 'old');
    assert.equal((await store.pushDevices()).length, 1);
    await store.revoke(admin.sid);
    assert.deepEqual(await store.pushDevices(), []);
    const expiring = await login('owner@gmail.com');
    await store.setPush(expiring, url, keys);
    await db.session.update({ where: { hash: expiring.sid }, data: { expires: 1 } });
    assert.deepEqual(await store.pushDevices(), []);
    const fresh = await login('owner@gmail.com');
    assert.equal(await db.pushDevice.count({ where: { endpoint: url } }), 0);
    await store.revoke(fresh.sid);
    assert.deepEqual(await store.pushDevices(), []);
  },
);
