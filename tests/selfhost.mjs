import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';
import { library, setup } from '../deploy/setup.mjs';
import { Store } from '../apps/api/test/sqlite.mjs';
import { createPortal } from '../apps/api/dist/server.js';

test(
  'Direct pairing, app import, owner login and stream through a private gateway',
  { timeout: 15000 },
  async (t) => {
    const address = '192.168.10.20',
      origin = 'https://localhost:8443';
    const apps = [
      { title: 'Desktop', app_id: 91 },
      { title: 'Demo 🎮', app_id: 42 },
    ];
    const host = {
      host_id: 0,
      name: 'My own host',
      owner: 'ThisUser',
      address,
      paired: 'NotPaired',
      server_state: 'Free',
      current_game: 0,
    };
    let added = false,
      player = false,
      paired = 0;
    const gateway = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      const data = body ? JSON.parse(body) : {};
      const send = (object) => res.end(JSON.stringify(object));
      const path = req.url.split('?')[0];
      if (path === '/api/login') {
        res.setHeader('Set-Cookie', 'session=' + data.name + '; Secure');
        return send({});
      }
      const admin = req.headers.cookie === 'session=admin';
      assert.ok(admin || req.headers.cookie === 'session=player');
      switch (path) {
        case '/api/roles':
          return send({ roles: [{ name: 'HollyPlay Player', id: 7 }] });
        case '/api/users':
          return send({ users: player ? [{ name: 'player' }] : [] });
        case '/api/user':
          assert.ok(admin && data.name === 'player' && data.role_id === 7);
          player = true;
          return send({});
        case '/api/hosts':
          res.write(JSON.stringify({ hosts: added ? [host] : [] }) + '\n');
          return res.end('{}\n');
        case '/api/host':
          if (req.method === 'POST') {
            assert.ok(admin && data.address === address);
            added = true;
          }
          if (req.method === 'PATCH') {
            assert.ok(admin && data.change_owner && data.owner === null);
            host.owner = 'Global';
          }
          return send({ host });
        case '/api/pair':
          assert.ok(!admin && host.owner === 'Global');
          paired++;
          res.write('{"Pin":"0123"}\n');
          host.paired = 'Paired';
          return send({ Paired: host });
        case '/api/apps':
          return send({ apps });
        case '/api/app/image':
          assert.ok(!admin);
          return res.end(Buffer.from('89504e470d0a1a0a', 'hex'));
        case '/api/host/cancel':
          host.current_game = 0;
          return send({});
        default:
          assert.fail(path);
      }
    });
    const wss = new WebSocketServer({ server: gateway });
    wss.on('connection', (ws) =>
      ws.once('message', (message) => {
        const { Request } = JSON.parse(message);
        assert.equal(Request.host_id, 0);
        assert.equal(Request.app_id, 42);
        host.current_game = 42;
        ws.send('{"Response":{"video_codec":1}}');
      }),
    );
    gateway.listen(0, '127.0.0.1');
    await once(gateway, 'listening');
    const base = 'http://127.0.0.1:' + gateway.address().port;
    t.after(() => {
      for (const socket of wss.clients) socket.terminate();
      gateway.close();
    });
    const messages = [];
    const run = () =>
      setup(
        address,
        {},
        (url, options) => fetch(url.replace('http://gateway:8080', base), options),
        (line) => messages.push(line),
      );
    const result = await run();
    assert.equal(result.host_id, 0);
    assert.deepEqual(
      result.games.map((g) => g.title),
      apps.map((a) => a.title),
    );
    assert.match(messages[0], /0123/);
    assert.deepEqual(await run(), result);
    assert.equal(paired, 1);
    assert.throws(() => library([apps[0], apps[0]]));
    const owner = 'owner@hollyplay.invalid';
    const db = new Store(':memory:', owner);
    db.signInLocal = () => db.signIn({ sub: 'local:owner', email: owner, hd: 'hollyplay.invalid' });
    const salt = randomBytes(16),
      password = randomBytes(18).toString('hex');
    const passwordHash =
      salt.toString('hex') +
      ':' +
      scryptSync(password, salt, 32, { N: 32768, maxmem: 67108864 }).toString('hex');
    const portal = createPortal({
      db,
      origin,
      library: result.games,
      gateway: base,
      relay: '',
      login: { name: 'player', password: 'test' },
      direct: { hostId: 0, passwordHash },
    });
    const url = await portal.listen({ port: 0, host: '127.0.0.1' });
    t.after(async () => {
      await portal.close();
      db.close();
    });
    let cookie = '';
    const call = (path, payload, site = origin) =>
      portal.inject({
        method: payload ? 'POST' : 'GET',
        url: '/api/' + path,
        headers: { origin: site, cookie },
        payload,
      });
    assert.equal((await call('library.json')).statusCode, 401);
    assert.notEqual((await call('auth/google', { credential: 'test' })).statusCode, 200);
    const challenge = async () => {
      const r = await call('auth/config');
      assert.equal(r.json().local, true);
      cookie = r.headers['set-cookie'].split(';')[0];
    };
    await challenge();
    assert.equal((await call('auth/local', { password }, 'https://invalid.example')).statusCode, 403);
    assert.equal((await call('auth/local', { password: 'wrong' })).statusCode, 401);
    assert.equal((await call('auth/local', { password })).statusCode, 401);
    await challenge();
    const login = await call('auth/local', { password });
    assert.equal(login.statusCode, 200);
    cookie = login.headers['set-cookie'][0].split(';')[0];
    for (const path of ['admin/desktop', 'game-session/start', 'game-window/quit'])
      assert.equal((await call(path, {})).statusCode, 404);
    const games = (await call('library.json')).json();
    assert.equal(games.length, 2);
    const { id, cover } = games.find((g) => g.title === apps[1].title);
    assert.equal((await call('art/' + id + '/' + cover)).statusCode, 200);
    assert.equal((await call('art/' + id + '/sun-91.png')).statusCode, 404);
    assert.equal((await call('seat', { id: 'desktop' })).statusCode, 403);
    host.server_state = null;
    assert.equal((await call('seat', { id })).statusCode, 409);
    host.server_state = 'Free';
    assert.equal((await call('seat', { id })).statusCode, 200);
    assert.equal((await call('hosts')).json().hosts[0].name, host.name);
    assert.equal((await call('apps?host_id=1')).statusCode, 403);
    assert.equal((await call('apps?host_id=0')).json().apps[0].app_id, 42);
    const ws = new WebSocket(url.replace('http:', 'ws:') + '/api/host/stream/web_socket', {
      headers: { cookie, origin },
    });
    await once(ws, 'open');
    ws.send(
      JSON.stringify({
        Request: {
          host_id: 0,
          app_id: 42,
          width: 1920,
          height: 1080,
          fps: 60,
          bitrate: 18000,
          supported_codecs: 1,
          preferred_codecs: 1,
        },
      }),
    );
    assert.ok(JSON.parse((await once(ws, 'message'))[0]).Response);
    assert.equal((await call('library.json', {})).statusCode, 200);
    assert.equal((await call('game-window', {})).json().id, id);
    assert.equal((await call('host/cancel', { host_id: 0, app_id: 91 })).statusCode, 409);
    assert.equal((await call('host/cancel', { host_id: 0, app_id: 42 })).statusCode, 200);
    ws.close();
    await once(ws, 'close');
    assert.equal((await call('logout', {})).statusCode, 200);
    assert.equal((await call('library.json')).statusCode, 401);
  },
);
