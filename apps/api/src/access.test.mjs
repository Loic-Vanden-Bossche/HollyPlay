import { arbitrate } from '../dist/seat.js';
import { DesktopGate, endpointOf } from '../dist/notifications.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { createPortal } from '../dist/server.js';
import { Store } from '../test/sqlite.mjs';
import { digest, now, verifyGoogle } from '../dist/identity.js';
const { WebSocket, WebSocketServer } = createRequire(import.meta.url)('ws');
const owner = 'owner@gmail.com';
test('A seat confirmation survives a heartbeat, never a new room or client', () => {
  const user = { sid: 'one', id: 1, profile: 'guest' };
  const row = { sid: user.sid, uid: user.id, since: 10, until: 20, game: 'demo' };
  const host = { state: 'running', profile: user.profile, clients: 0 };
  const snapshot = { user, host, row, time: 19, generation: 'g' };
  const initial = arbitrate(snapshot);
  assert.ok(initial.mine && initial.canEnd);
  assert.equal(arbitrate({ ...snapshot, time: 20 }).mine, false);
  assert.equal(arbitrate({ ...snapshot, row: { ...row, until: 25 } }).revision, initial.revision);
  for (const change of [
    { room: { sid: 'two', connectedAt: 21 } },
    { host: { ...host, clients: 1 } },
    { generation: 'new' },
  ])
    assert.notEqual(arbitrate({ ...snapshot, ...change }).revision, initial.revision);
  assert.equal(arbitrate({ ...snapshot, host: { ...host, clients: 1 } }).canEnd, false);
});

test('Only signed Google tokens for this site and challenge', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const base = {
    sub: '10',
    email: owner,
    email_verified: true,
    aud: 'site',
    nonce: 'n',
    iat: now(),
    exp: now() + 120,
    iss: 'accounts.google.com',
  };
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  function jwt(changes) {
    const data = enc({ alg: 'RS256', kid: 'a' }) + '.' + enc({ ...base, ...changes });
    return data + '.' + sign('sha256', Buffer.from(data), privateKey).toString('base64url');
  }
  const verify = (value) => verifyGoogle(value, 'site', 'n', () => publicKey);
  assert.equal((await verify(jwt())).sub, '10');
  const photo = 'https://lh3.googleusercontent.com/a/test';
  const identity = await verify(jwt({ name: '  Jane    Doe  ', picture: photo }));
  assert.equal(identity.name, 'Jane Doe');
  assert.equal(identity.picture, photo);
  for (const picture of [
    'http://lh3.googleusercontent.com/a',
    'https://lh3.googleusercontent.com.other.test/x',
    'https://bad@lh3.googleusercontent.com/a',
    'data:image/png;base64,eA==',
    'bad',
    null,
  ]) {
    assert.equal((await verify(jwt({ picture }))).picture, null);
  }
  for (const change of [
    { aud: 'other' },
    { iss: 'other' },
    { exp: now() - 1 },
    { email_verified: false },
    { nonce: 'wrong' },
    { azp: 'other' },
  ])
    await assert.rejects(verify(jwt(change)));
  await assert.rejects(verify(jwt() + 'a'));
});
test('No first-user escalation, stable unique save profiles, exclusive seats', () => {
  const db = new Store(':memory:', owner);
  const login = (sub, email) => db.user(digest(db.signIn({ sub, email })));
  const a = login('a', 'a@gmail.com'),
    b = login('b', 'b@gmail.com'),
    admin = login('o', owner);
  assert.equal(a.status, 'pending');
  assert.equal(admin.admin, 1);
  assert.throws(() => login('other', owner));
  assert.throws(() => db.change(a, b.id, 'active'));
  assert.throws(() => db.change(admin, admin.id, 'blocked'));
  for (const u of [a, b]) db.change(admin, u.id, 'active');
  assert.notEqual(a.profile, b.profile);
  assert.equal(a.profile, login('a', 'a@gmail.com').profile);
  db.claim(a, 'larpcity', true);
  assert.throws(() => db.claim(b, 'larpcity', true));
  db.renew(a.sid, -1);
  assert.throws(() => db.claim(b, 'larpcity', false));
  db.claim(b, 'larpcity', true);
  db.close?.();
});
test(
  'Gateway, approval, launch, spectator injection, takeover and revocation',
  { timeout: 14000 },
  async (t) => {
    const db = process.env.TEST_DATABASE_URL
      ? (await import('../dist/database.js')).openDatabase(process.env.TEST_DATABASE_URL, owner)
      : new Store(':memory:', owner);
    const origin = 'https://test.example';
    const library = ['larpcity', '730', '489830', 'ea16050355', 'ea12345'].map((id) => ({
      id,
      title: id,
      lastPlayed: id === '730' ? 100 : 0,
      installed: true,
      playable: true,
    }));
    let state = { state: 'stopped', profile: 'owner', clients: 0 },
      focusRequests = 0,
      protectedDesktop = false,
      requests = 0,
      visible = true;
    const mock = createServer((req, res) => {
      const path = req.url.split('?')[0];
      if (path === '/game-window/focus') {
        assert.equal(req.url, '/game-window/focus?id=larpcity&instance=45004-134417442129005682');
        focusRequests++;
      }
      if (path === '/api/login') res.setHeader('Set-Cookie', 'upstream=secret; Secure');
      if (path === '/api/game-session/stop') state = { state: 'stopped', profile: 'owner', clients: 0 };
      if (path === '/api/game-session/start')
        state = { state: 'running', profile: req.headers['x-hollyplay-profile'], clients: 0 };
      res.end(
        JSON.stringify(
          {
            '/api/library.json': library,
            '/api/game-session': state,
            '/api/game-session/start': state,
            '/api/game-session/stop': state,
            '/api/hosts': { hosts: [{ name: 'HollyGaming POC', host_id: 7, paired: 'Paired' }] },
            '/api/host': { host: { current_game: 0 } },
            '/api/apps': {
              apps: [
                { title: 'larpcity', app_id: 33 },
                { title: 'Desktop', app_id: 77 },
              ],
            },
            '/game-window': {
              protectedDesktop,
              id: req.url === '/game-window' ? 'ea16050355' : 'larpcity',
              instance: 'abc',
              area: visible ? [0, 0, 1, 1] : null,
            },
          }[path] || {},
        ),
      );
    });
    const wss = new WebSocketServer({ server: mock });
    const events = [];
    let upstream;
    wss.on('connection', (ws) => {
      upstream = ws;
      ws.once('message', () => {
        ws.send('{"Response":{"video_codec":1}}');
        ws.on('message', (data) => {
          if (data.toString('hex') !== '00020302000000') events.push(data[1]);
          else requests++;
        });
      });
    });
    const listen = async (server) => {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      return 'http://127.0.0.1:' + server.address().port;
    };
    const host = await listen(mock);
    const portal = createPortal({
      db,
      client: 'client',
      origin,
      library,
      gateway: host,
      relay: host,
      control: host,
      sessionKey: 'abc',
      login: { password: 'p' },
      verify: async (email) => ({
        email,
        sub: email,
        name: 'Test User',
        picture: 'https://lh3.googleusercontent.com/a/test',
      }),
    });
    const base = await portal.listen({ port: 0, host: '127.0.0.1' });
    const fault = t.mock.method(db, 'seat', () => Promise.reject(new Error('simulated outage')));
    try {
      assert.equal((await fetch(base + '/ready')).status, 503);
      assert.equal((await fetch(base + '/live')).status, 200);
    } finally {
      fault.mock.restore();
    }
    assert.equal((await fetch(base + '/ready')).status, 200);
    assert.equal((await fetch(base + '/api/user')).status, 401);
    const sockets = [];
    t.after(async () => {
      for (const ws of [...sockets, ...wss.clients]) ws.terminate();
      await portal.close();
      mock.close();
      await db.close();
    });
    const call = (cookie, path, data, site = origin) =>
      fetch(base + '/api/' + path, {
        method: data ? 'POST' : 'GET',
        headers: { origin: site, cookie, 'content-type': 'application/json' },
        body: JSON.stringify(data),
      });
    const login = async (email) => {
      const n = (await call('', 'auth/config')).headers.get('set-cookie').split(';')[0];
      const r = await call(n, 'auth/google', { credential: email });
      assert.equal(r.status, 200);
      assert.equal((await call(n, 'auth/google', { credential: email })).status, 401);
      return r.headers.get('set-cookie').split(';')[0];
    };
    const a = await login('a@gmail.com'),
      admin = await login(owner);
    assert.equal((await call(a, 'library.json')).status, 403);
    const me = await (await call(a, 'user')).json();
    const { id } = me;
    assert.equal(me.name, 'Test User');
    assert.equal(me.email, 'a@gmail.com');
    assert.equal(me.picture, 'https://lh3.googleusercontent.com/a/test');
    for (const field of ['sid', 'sub', 'profile']) assert.ok(!(field in me));
    assert.equal((await call(a, 'account/sessions')).status, 403);
    const second = await login(owner);
    assert.deepEqual(await (await call(admin, 'account/sessions')).json(), { others: 1 });
    assert.equal((await call(admin, 'account/sessions', {}, 'https://evil.example')).status, 403);
    assert.deepEqual(await (await call(admin, 'account/sessions', {})).json(), { others: 0 });
    assert.equal((await call(second, 'user')).status, 401);
    assert.equal((await call(a, 'user')).status, 200);
    const list = await (await call(admin, 'admin/users')).json();
    assert.equal(list[0].picture, me.picture);
    assert.equal(
      (await call(admin, 'admin/users', { id, status: 'active' }, 'https://evil.example')).status,
      403,
    );
    assert.equal((await call(admin, 'admin/users', { id, status: 'active' })).status, 200);
    assert.equal((await call(a, 'admin/users')).status, 403);
    assert.equal((await call(a, 'seat', { id: 'desktop' })).status, 403);
    assert.equal((await call(a, 'seat', { id: '730' })).status, 403);
    const games = await (await call(a, 'library.json')).json();
    const ea = games.find((game) => game.id === 'ea16050355');
    assert.equal(ea.saveMode, 'shared');
    assert.equal(ea.playable, true);
    assert.equal(games.find((game) => game.id === 'ea12345').playable, false);
    assert.equal((await call(a, 'seat', { id: ea.id })).status, 403);
    const seat = async (cookie) => (await call(cookie, 'seat')).json();
    const end = (cookie, revision) =>
      fetch(base + '/api/game-session/stop', {
        method: 'POST',
        headers: { origin, cookie, 'X-HollyPlay-Seat': revision },
      });
    const claim = async (cookie) => call(cookie, 'seat', { id: 'larpcity' });
    const socket = async (cookie, observe = false, app_id = 33) => {
      const ws = new WebSocket(
        base.replace('http', 'ws') + '/api/host/stream/web_socket' + (observe ? '?observe=1' : ''),
        { headers: { origin, cookie } },
      );
      sockets.push(ws);
      await once(ws, 'open');
      ws.send(
        JSON.stringify({
          Request: {
            host_id: 7,
            app_id,
            width: 1920,
            height: 1080,
            fps: 60,
            bitrate: 18000,
            supported_codecs: 1,
            preferred_codecs: 1,
          },
        }),
      );
      return ws;
    };
    // A verified game in the owner's desktop session affects the catalog
    // order without creating a play for the next account.
    assert.equal(games.find((g) => g.id === '730').catalogRank, 0);
    assert.ok(games.every((g) => g.lastPlayed === 0));
    assert.equal((await call(admin, 'seat', { id: 'desktop' })).status, 200);
    assert.equal((await call(admin, 'game-session/start', {})).status, 200);
    const desktop = await socket(admin, false, 77);
    await once(desktop, 'message');
    upstream.send(Buffer.from([1, 1, 1]));
    await wait(850);
    const refreshed = await (await call(a, 'library.json')).json();
    assert.equal(refreshed.find((g) => g.id === ea.id).catalogRank, 0);
    assert.equal(refreshed.find((g) => g.id === '730').catalogRank, 1);
    assert.ok(refreshed.every((g) => g.lastPlayed === 0));
    const ownerGames = await (await call(admin, 'library.json')).json();
    assert.ok(ownerGames.find((g) => g.id === ea.id).lastPlayed > 0);
    assert.equal((await end(admin, (await seat(admin)).revision)).status, 200);
    // Expired launch vs a long wake with a responsive tab.
    const realNow = Date.now;
    let offset = 0;
    const clock = t.mock.method(Date, 'now', () => realNow() + offset);
    const cold = await (await claim(a)).json();
    offset += 45000;
    await call(a, 'seat/launch', { launch: cold.launch, cancel: false });
    offset += 30000;
    assert.equal((await claim(admin)).status, 409);
    assert.equal((await call(a, 'game-session/start', {})).status, 200);
    offset += 61000;
    assert.equal((await seat(admin)).launching, false);
    assert.equal((await seat(admin)).canEnd, true);
    assert.equal((await (await claim(admin)).json()).reason, 'profile');
    assert.equal((await end(admin, (await seat(admin)).revision)).status, 200);
    assert.equal((await claim(a)).status, 200);
    offset += 61000;
    assert.equal((await call(a, 'game-session/start', {})).status, 409);
    assert.equal((await claim(admin)).status, 200);
    assert.equal((await end(admin, (await seat(admin)).revision)).status, 200);
    clock.mock.restore();
    const { launch } = await (await claim(a)).json();
    assert.ok(launch);
    assert.equal((await seat(admin)).launching, true);
    assert.equal((await claim(admin)).status, 409);
    const newer = await (await claim(a)).json();
    await call(a, 'seat/launch', { launch, cancel: true });
    assert.equal((await seat(admin)).launching, true);
    await call(a, 'seat/launch', { launch: newer.launch, cancel: true });
    assert.equal((await seat(admin)).busy, false);
    assert.equal((await claim(admin)).status, 200);
    await call(a, 'seat/launch', { launch, cancel: true });
    assert.equal((await claim(a)).status, 409);
    assert.equal((await end(admin, (await seat(admin)).revision)).status, 200);
    assert.equal((await claim(a)).status, 200);
    assert.equal((await call(a, 'game-session/start', {})).status, 200);
    const old = await seat(admin);
    const browser = await login('a@gmail.com');
    assert.equal((await seat(browser)).busy, false);
    assert.equal((await claim(browser)).status, 200);
    assert.equal((await seat(a)).mine, false);
    assert.equal((await end(admin, (await seat(browser)).revision + 'x')).status, 409);
    assert.equal((await call(admin, 'game-session/stop', {})).status, 409);
    assert.equal((await end(admin, old.revision)).status, 409);
    const current = await seat(admin);
    state.clients = null;
    assert.equal((await claim(browser)).status, 409);
    state.clients = 1;
    assert.equal((await end(admin, current.revision)).status, 409);
    assert.equal((await claim(browser)).status, 409);
    state.clients = 0;
    assert.equal((await end(admin, (await seat(admin)).revision)).status, 200);
    assert.equal((await seat(admin)).canEnd, false);
    assert.equal((await call(a, 'seat', { id: ea.id, acceptShared: true })).status, 200);
    assert.equal((await call(a, 'seat', { id: '489830' })).status, 403);
    assert.equal((await call(a, 'seat', { id: 'larpcity' })).status, 200);
    assert.equal((await call(admin, 'seat', { id: 'desktop' })).status, 409);
    assert.equal((await call(a, 'game-session/start', {})).status, 200);
    const reserved = await seat(admin);
    assert.equal(reserved.live, false);
    assert.equal(reserved.playerId, id);
    assert.equal(reserved.connectedAt, undefined);
    state.clients = 1;
    const native = await seat(admin);
    assert.equal(native.clients, 1);
    assert.equal(native.player, null);
    assert.equal(native.email, undefined);
    assert.equal(native.title, null);
    state.clients = 0;
    assert.equal((await call(a, 'wake-check')).status, 200);
    assert.equal((await call(admin, 'wake-check')).status, 403);
    assert.equal((await call(a, 'hosts')).status, 200);
    assert.equal((await call(a, 'apps?host_id=7')).status, 200);
    assert.equal((await call(a, 'game-window?id=730', {})).status, 403);
    assert.equal((await call(a, 'game-window?id=larpcity', {})).status, 200);
    assert.equal((await call(a, 'game-window/quit?id=730&instance=abc', {})).status, 403);
    assert.equal((await call(a, 'library.json', {})).status, 200);
    assert.ok((await (await call(a, 'library.json')).json())[0].lastPlayed > 0);
    assert.match(state.profile, /^[0-9a-f]{32}$/);
    const focus = (cookie) =>
      call(cookie, 'game-window/focus', { instance: '45004-134417442129005682' });
    assert.equal((await focus(a)).status, 409);
    const forged = await socket(a, false, 123);
    assert.equal((await once(forged, 'close'))[0], 1008);
    visible = false;
    const player = await socket(a);
    await once(player, 'message');
    const received = [];
    player.on('message', (data) => received.push([...data]));
    upstream.send(Buffer.from([1, 1, 0]));
    await wait(250);
    assert.deepEqual(received, []);
    const initialRequests = requests;
    visible = true;
    // Simulate the encoder ignoring the first request while it reconfigures.
    for (let i = 0; i < 40 && requests < initialRequests + 2; i++) await wait(100);
    assert.ok(requests >= initialRequests + 2);
    upstream.send(Buffer.from([1, 0, 0]));
    await wait(60);
    assert.deepEqual(received, []);
    const other = await socket(a);
    assert.equal((await once(other, 'close'))[0], 1008);
    const observer = await socket(admin, true);
    await once(observer, 'message');
    assert.equal((await focus(admin)).status, 409);
    assert.equal((await call(a, 'game-window/focus', { instance: 'invalid' })).status, 400);
    assert.equal((await focus(a)).status, 200);
    assert.equal(focusRequests, 1);
    const live = await seat(admin);
    assert.equal(live.live, true);
    assert.equal(live.playerId, id);
    assert.equal(live.player, me.name);
    assert.equal(live.email, me.email);
    assert.equal(live.picture, me.picture);
    assert.equal(live.title, 'larpcity');
    assert.ok(live.connectedAt > 0 && live.connectedAt <= Date.now());
    const privateSeat = await seat(a);
    for (const field of ['player', 'playerId', 'email', 'picture', 'title', 'connectedAt', 'sid'])
      assert.ok(!(field in privateSeat));
    const video = once(observer, 'message');
    upstream.send(Buffer.from([1, 1, 1]));
    assert.equal((await video)[0][0], 1);
    observer.send(Buffer.from([0, 5]));
    player.send(Buffer.from([0, 8]));
    await wait(75);
    assert.deepEqual(events, [8]);
    visible = false;
    await wait(300);
    player.send(Buffer.from([0, 7]));
    await wait(50);
    assert.deepEqual(events, [8]);
    assert.equal((await call(a, 'admin/takeover', {})).status, 403);
    assert.equal((await call(admin, 'admin/takeover', {})).status, 200);
    assert.equal((await seat(admin)).email, owner);
    observer.send(Buffer.from([0, 9]));
    await wait(75);
    assert.deepEqual(events, [8, 9]);
    protectedDesktop = true;
    await wait(600);
    assert.equal((await seat(admin)).protectedDesktop, true);
    assert.equal((await focus(admin)).status, 409);
    assert.equal(focusRequests, 1);
    assert.equal((await seat(a)).protectedDesktop, undefined);
    observer.send(Buffer.from([0, 10]));
    await wait(60);
    assert.deepEqual(events, [8, 9]);
    const before = requests;
    protectedDesktop = false;
    await wait(600);
    assert.equal((await seat(admin)).protectedDesktop, false);
    assert.ok(requests > before);
    observer.send(Buffer.from([0, 11]));
    await wait(60);
    assert.deepEqual(events, [8, 9]);
    upstream.send(Buffer.from([1, 1, 1]));
    await wait(60);
    observer.send(Buffer.from([0, 12]));
    await wait(60);
    assert.deepEqual(events, [8, 9, 12]);
    assert.equal((await call(a, 'game-session/stop', {})).status, 409);
    assert.equal((await call(admin, 'admin/users', { id, status: 'blocked' })).status, 200);
    assert.equal((await call(a, 'user')).status, 401);
    assert.equal((await call(admin, 'logout', {})).status, 200);
    await wait(30);
    assert.equal(observer.readyState, 3);
  },
);

test('provider metadata cannot grant access, change titles or escape the art cache', async (t) => {
  const { mkdtempSync, writeFileSync, mkdirSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { catalog, catalogReader } = await import('../dist/catalog.js');
  const dir = mkdtempSync(join(tmpdir(), 'hp-art-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const row = { id: 'custom', title: 'Safe', playable: false, installed: true, cover: 'original.jpg' };
  const name = 'sg-cover-12345678901234567890.jpg';
  const file = join(dir, 'metadata.json');
  writeFileSync(
    file,
    JSON.stringify({
      custom: {
        title: 'Safe',
        igdb: { title: 'Unsafe', playable: true, year: 2024, genres: 'invalid', developer: {} },
        steamgrid: { images: { cover: name, hero: '../bad.jpg' } },
      },
    }),
  );
  const [decorated] = await catalog([row], dir);
  assert.equal(decorated.cover, row.cover);
  assert.equal(decorated.year, 2024);
  assert.equal(decorated.genres, undefined);
  assert.equal(decorated.developer, undefined);
  assert.equal(decorated.playable, false);
  assert.equal(decorated.title, row.title);
  assert.equal(decorated.hero, undefined);
  mkdirSync(join(dir, row.id));
  writeFileSync(join(dir, row.id, name), '');
  assert.equal((await catalog([row], dir))[0].cover, name);
  assert.equal((await catalog([{ ...row, keepArtwork: true }], dir))[0].cover, row.cover);
  const read = catalogReader([row], dir);
  const [a, b] = await Promise.all([read(), read()]);
  assert.equal(a, b);
  assert.equal(await read(), a);
  writeFileSync(file, JSON.stringify({ custom: { title: 'Safe', igdb: { year: 2025 } } }));
  const updated = await read();
  assert.equal(updated[0].year, 2025);
  writeFileSync(file, '{');
  assert.equal(await read(), updated);
  assert.deepEqual(await catalog([row], dir), [row]);
});

test('Desktop decisions expire, cannot be replayed and release on cancellation', async () => {
  let clock = Date.now();
  const gate = new DesktopGate(50, () => clock);
  const notice = { player: 'Sam', game: 'Game' };
  const ctrl = new AbortController();
  const { signal } = ctrl;
  assert.equal(await gate.ask(notice, signal), 'offline');
  clock += 300001;
  assert.equal(await gate.ask(notice, signal), 'away');
  const next = gate.poll(true, signal);
  const decision = gate.ask(notice, signal);
  const prompt = await next;
  const restarted = new DesktopGate(50, () => clock);
  assert.equal(restarted.decide(prompt.id, 'allow'), false);
  assert.equal(await restarted.ask(notice, signal), 'offline');
  assert.throws(() => gate.ask(notice, signal));
  assert.equal(gate.decide('other', 'allow'), false);
  assert.equal(await decision, 'expired');
  assert.equal(gate.decide(prompt.id, 'allow'), false);
  const cancelled = gate.ask(notice, signal);
  ctrl.abort();
  assert.equal(await cancelled, 'cancelled');
  assert.equal(gate.pending, false);
  const inactive = new AbortController().signal;
  const waiting = gate.poll(false, inactive);
  const auto = gate.ask(notice, inactive);
  assert.ok(gate.decide((await waiting).id, 'away'));
  assert.equal(await auto, 'away');
  for (const endpoint of [
    'http://fcm.googleapis.com/path',
    'https://127.0.0.1/test',
    'https://fcm.googleapis.com.evil.example/a',
    'https://user@web.push.apple.com/path',
  ])
    assert.throws(() => endpointOf(endpoint));
  assert.equal(endpointOf('https://web.push.apple.com/path'), 'https://web.push.apple.com/path');
});
test(
  'Only the desktop can authorize a player and only the owner can enroll for push',
  { timeout: 6000 },
  async (t) => {
    const origin = 'https://test.example';
    const desktopKey = 'd'.repeat(64);
    const host = createServer((req, res) => res.end(JSON.stringify({ state: 'stopped', clients: 0 })));
    host.listen(0, '127.0.0.1');
    await once(host, 'listening');
    const control = 'http://127.0.0.1:' + host.address().port;
    let pushes = 0,
      claims = 0;
    const db = {
      user: (sid) => ({
        sid,
        id: sid === digest('sam') ? 1 : 2,
        admin: sid === digest('admin'),
        status: 'active',
        name: 'Sam',
      }),
      seat: () => null,
      claim: () => {
        claims++;
      },
      pushDevices: () => {
        pushes++;
        return [];
      },
    };
    const app = createPortal({
      db,
      client: 'client',
      origin,
      library: [{ id: 'larpcity', title: 'Game', installed: true, playable: true }],
      gateway: control,
      relay: control,
      control,
      sessionKey: 'abc',
      login: { password: 'p' },
      alerts: { desktopKey, publicKey: 'public', privateKey: 'private' },
    });
    const base = await app.listen({ port: 0, host: '127.0.0.1' });
    t.after(async () => {
      host.close();
      await app.close();
    });
    const request = (user, path, body) =>
      fetch(base + '/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          origin,
          'content-type': 'application/json',
          ...(user === 'pc'
            ? { 'X-HollyPlay-Desktop': desktopKey, 'X-HollyPlay-Active': '1' }
            : { cookie: '__Host-hollyplay=' + user }),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(3000),
      });
    assert.equal((await request('sam', 'admin/notifications')).status, 403);
    assert.equal((await request('admin', 'owner/next')).status, 403);
    assert.equal((await request('sam', 'owner/decision', { id: 'x', decision: 'allow' })).status, 403);
    for (const decision of ['deny', 'allow']) {
      const next = request('pc', 'owner/next');
      for (let i = 0; i < 20; i++) {
        const info = await (await request('admin', 'admin/notifications')).json();
        if (info.desktop) break;
        await wait(10);
      }
      const launch = request(decision === 'allow' ? 'jo' : 'sam', 'seat', { id: 'larpcity' });
      const { prompt } = await (await next).json();
      assert.equal(prompt.game, 'Game');
      assert.equal(claims, 0);
      const answer = () => request('pc', 'owner/decision', { id: prompt.id, decision });
      assert.equal((await answer()).status, 200);
      assert.equal((await answer()).status, 409);
      const result = await launch;
      if (decision === 'deny') assert.equal((await result.json()).reason, 'owner-deny');
      else assert.ok((await result.json()).launch);
    }
    assert.equal(claims, 1);
    assert.equal(pushes, 2);
  },
);
