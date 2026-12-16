import type { FastifyRequest } from 'fastify';
import type { IncomingMessage } from 'node:http';
import type { PostgresStore } from '@hollyplay/database';
import type { Account } from './stream.js';
import { catalogReader, catalogRanks, type Game } from './catalog.js';
import { openDatabase } from './database.js';
declare module 'fastify' {
  interface FastifyRequest {
    account?: Account;
  }
  interface FastifyContextConfig {
    scope?: 'public' | 'signed' | 'active';
  }
}
import { localVerifier } from './local.js';
interface Config {
  direct?: { hostId: number | null; passwordHash: string };
  db: PostgresStore;
  client: string;
  origin: string;
  gateway: string;
  relay: string;
  control: string;
  sessionKey: string;
  login: { name: string; password: string };
  library: Game[];
  pairOrigin?: string;
  verify?: typeof verifyGoogle;
  alerts?: NotificationConfig;
}
import { arbitrate, profile, type HostState, type Pending } from './seat.js';
type GatewayData = {
  hosts: { name: string; paired: string; host_id: number }[];
  apps: { title: string; app_id: number }[];
  host: { current_game: number; server_state?: string | null; paired?: string };
};
import Fastify from 'fastify';
import { claimSchema, accessChangeSchema } from '#contracts';
import { readFileSync } from 'node:fs';
import { token, digest, now, verifyGoogle, requireThat as check } from './identity.js';
import { notifications, type NotificationConfig } from './notifications.js';
import { streams } from './stream.js';

const key = '__Host-hollyplay',
  challenge = '__Host-hpLogin';
const cookie = (req: IncomingMessage, name: string) =>
  req.headers.cookie
    ?.split(/; */)
    .find((pair) => pair.startsWith(name + '='))
    ?.slice(name.length + 1);
const setCookie = (name: string, value: string, age: number) =>
  name + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + age;
const shared = new Set(['730', '1085660', '553850', 'ea16050355']);
function access(g: Game | undefined, user: Account) {
  if (!g?.playable || !g.installed) return null;
  if (g.id === 'desktop' || g.title === 'Desktop') return user.admin ? 'owner' : null;
  if (shared.has(g.id)) return 'shared';
  if (g.id === 'larpcity') return 'profile';
  return user.admin ? 'owner' : null;
}
function body<T = Record<string, string>>(
  req: FastifyRequest,
  schema?: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
): T {
  check(req.body && typeof req.body === 'object' && !Array.isArray(req.body), 400);
  if (!schema) return req.body as T;
  const parsed = schema.safeParse(req.body);
  check(parsed.success, 400);
  return parsed.data;
}
async function fetchLocal(url: string, options: RequestInit = {}, timeout = 8000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeout), redirect: 'error', ...options });
  check(r.ok, r.status === 409 ? 409 : 503);
  return r;
}
export function createPortal({
  db,
  client,
  origin,
  gateway,
  relay,
  control,
  sessionKey,
  login,
  library,
  pairOrigin,
  alerts,
  direct,
  verify = verifyGoogle,
}: Config) {
  check((direct || (client && sessionKey)) && origin && login.password);
  const verifyLocal = direct && localVerifier(direct.passwordHash);
  let gatewayLogin: Promise<string> | null = null;
  async function session(req: IncomingMessage) {
    const raw = cookie(req, key);
    const user = raw ? await db.user(digest(raw)) : undefined;
    if (direct && user && (!user.admin || user.email !== 'owner@hollyplay.invalid')) return undefined;
    return user;
  }
  async function paired() {
    const r = await fetchLocal(gateway + '/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(login),
    });
    const pair = r.headers.get('set-cookie')?.split(';')[0];
    check(pair, 503);
    return pair;
  }
  async function gatewayResponse(path: string, payload?: unknown, retry = true): Promise<Response> {
    try {
      const pair = await (gatewayLogin ??= paired());
      const r = await fetch(gateway + '/api/' + path, {
        method: payload ? 'POST' : 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(6000),
        headers: { Cookie: pair, 'Content-Type': 'application/json' },
        body: payload ? JSON.stringify(payload) : undefined,
      });
      if (retry && [401, 403, 409].includes(r.status)) {
        gatewayLogin = null;
        return gatewayResponse(path, payload, false);
      }
      check(r.ok, 503);
      return r;
    } catch (e) {
      gatewayLogin = null;
      throw e;
    }
  }
  async function moon(path: string, payload?: unknown): Promise<GatewayData> {
    const r = await gatewayResponse(path, payload);
    if (payload) return {} as GatewayData;
    if (path === 'hosts') {
      check(r.body, 503);
      const reader = r.body.getReader();
      let data = '';
      try {
        while (data.length < 65536) {
          const { done, value } = await reader.read();
          if (done) break;
          data += Buffer.from(value).toString();
          if (data.includes('\n')) break;
        }
        return JSON.parse(data.split('\n')[0] ?? '') as GatewayData;
      } finally {
        await reader.cancel();
      }
    }
    return r.json() as Promise<GatewayData>;
  }

  const apps = new Map(library.map((g) => [g.id, g]));
  if (!direct) apps.set('desktop', { id: 'desktop', title: 'Desktop', installed: true, playable: true });
  async function state(action = '', profile = 'owner'): Promise<HostState> {
    if (direct) {
      check(!action, 404);
      if (direct.hostId === null) return { state: 'unavailable' };
      const { host } = await moon('host?host_id=' + direct.hostId);
      if (!host.server_state || host.paired !== 'Paired') return { state: 'unavailable' };
      // Direct Sunshine has no Windows session controller. Only the portal room is observable.
      return { state: 'running', clients: 0, profile: 'owner' };
    }
    const r = await fetchLocal(
      control + '/api/game-session' + action,
      {
        method: action ? 'POST' : 'GET',
        headers: {
          Origin: origin,
          'X-HollyGaming-Session-Key': sessionKey,
          'X-HollyPlay-Profile': profile,
        },
      },
      action ? 18000 : 4000,
    );
    return r.json() as Promise<HostState>;
  }
  const windowStatus = async (
    id?: string,
  ): Promise<{ id?: string; area?: number[]; instance?: string; protectedDesktop?: boolean }> =>
    direct
      ? {}
      : ((
          await fetchLocal(
            relay + '/game-window' + (id ? '?id=' + encodeURIComponent(id) : ''),
            { method: 'POST', headers: { Origin: origin } },
            1500,
          )
        ).json() as Promise<{
          id?: string;
          area?: number[];
          instance?: string;
          protectedDesktop?: boolean;
        }>);
  async function seat(user: Account) {
    const row = await db.seat();
    check(
      row?.sid === user.sid && row.until > now() && (await db.user(user.sid))?.status === 'active',
      409,
    );
    return row;
  }
  async function hostInfo() {
    const host = (await moon('hosts')).hosts.find(
      (h) =>
        (direct ? h.host_id === direct.hostId : h.name === 'HollyGaming POC') && h.paired === 'Paired',
    );
    check(host, 503);
    return { name: host.name, paired: host.paired, host_id: host.host_id };
  }
  async function resolve(user: Account, hostId: number) {
    const row = await seat(user);
    check((direct ? direct.hostId : (await hostInfo()).host_id) === hostId);
    const [details, list] = await Promise.all([
      moon('host?host_id=' + hostId),
      moon('apps?host_id=' + hostId),
    ]);
    const g = apps.get(row.game);
    const app = list.apps.find((a) => a.title === g?.title);
    if (direct) check(details.host.paired === 'Paired' && details.host.server_state, 503);
    const running = direct && list.apps.find((a) => a.app_id === details.host.current_game);
    check(app && access(g, user), 403);
    return {
      current: details.host.current_game,
      running: running ? { app_id: running.app_id, title: running.title } : undefined,
      app: { app_id: app.app_id, title: app.title },
      game: row.game,
    };
  }
  let busy = false;
  async function exclusive<T>(fn: () => Promise<T>) {
    check(!busy, 409);
    busy = true;
    try {
      return await fn();
    } finally {
      busy = false;
    }
  }
  async function authorize(user: Account, r: { host_id: number; app_id: number }) {
    const { app, game, current } = await resolve(user, r.host_id);
    check(app.app_id === r.app_id && (!current || current === r.app_id));
    let host = await state();
    for (let i = 0; i < 3 && host.clients == null; i++) {
      await new Promise((resolve) => setTimeout(resolve, 450));
      host = await state();
    }
    check(host.state === 'running' && host.clients === 0 && host.profile === profile(user), 409);
    check((await seat(user)).game === game);
    return { hostId: r.host_id, appId: r.app_id, game, cookie: await (gatewayLogin ??= paired()) };
  }
  const nonces = new Map<string, number>();
  const app = Fastify({ bodyLimit: 16383, exposeHeadRoutes: false, requestTimeout: 15000 });
  const server = app.server;
  // Refresh only the shared display metadata. No file I/O on the user path.
  const readCatalog = catalogReader(library);
  let rows = library;
  let refreshTimer: NodeJS.Timeout;
  app.addHook('onReady', async () => {
    if (direct) return;
    rows = await readCatalog();
    refreshTimer = setInterval(() => {
      void readCatalog().then((next) => {
        rows = next;
      });
    }, 5000).unref();
  });
  app.addHook('onClose', (_server, done) => {
    clearInterval(refreshTimer);
    done();
  });
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, text, done) => {
    try {
      done(null, text ? (JSON.parse(String(text)) as unknown) : undefined);
    } catch {
      done(Object.assign(new Error('Invalid JSON'), { statusCode: 400 }));
    }
  });
  app.addHook('onRequest', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    if (req.method === 'POST') check(req.headers.origin === origin);
  });
  app.addHook('onResponse', (req, reply, done) => {
    const phase = req.routeOptions.url;
    if (req.method === 'POST' && (phase === '/api/seat' || phase?.startsWith('/api/game-session/')))
      console.info(
        JSON.stringify({
          event: 'launch_phase',
          requestId: req.id,
          phase,
          status: reply.statusCode,
          elapsedMs: Math.round(reply.elapsedTime),
        }),
      );
    done();
  });
  app.setErrorHandler((err, req, reply) => {
    const info = err as { status?: number; statusCode?: number };
    const code = info.status ?? info.statusCode ?? 503;
    if (code >= 500)
      console.error(
        JSON.stringify({
          event: 'request_failed',
          requestId: req.id,
          phase: req.routeOptions.url,
          method: req.method,
          status: code,
          elapsedMs: Math.round(reply.elapsedTime),
          category: err instanceof Error ? err.name : 'unknown',
        }),
      );
    reply.code(code >= 400 && code < 500 ? code : err instanceof SyntaxError ? 400 : 503).send({});
  });
  // One gateway owns the WebSocket room and its short pre-connection lock.
  // The database identifies the profile to resume, never proof of a live player.
  let pending: Pending | undefined;
  let generation = token();
  const hub = streams(server, {
    db,
    origin,
    session,
    authorize,
    exclusive,
    relay,
    gateway,
    windowStatus,
    async recordDesktopGame(uid, id) {
      const game = apps.get(id);
      if (id !== 'desktop' && game?.installed && game.playable) await db.record(uid, id);
    },
    onConnected() {
      pending = undefined;
      generation = token();
    },
  });

  async function snapshot(user: Account, requestId: string) {
    const start = performance.now();
    const host = await state().catch((): HostState => {
      console.warn(
        JSON.stringify({
          event: 'dependency_unavailable',
          requestId,
          phase: 'seat',
          category: 'session-control',
          elapsedMs: Math.round(performance.now() - start),
        }),
      );
      return { state: 'unavailable' };
    });
    const row = await db.seat();
    const candidate = pending;
    const launch =
      candidate &&
      row?.sid === candidate.sid &&
      (await db.user(row.sid))?.status === 'active' &&
      pending === candidate &&
      candidate.expires > now() &&
      row.since + 300 > now()
        ? candidate
        : undefined;
    return arbitrate({ user, host, row, launch, room: hub.room(), generation, time: now() });
  }
  app.decorateRequest('account');
  app.addHook('preHandler', async (req) => {
    const scope = req.routeOptions.config.scope;
    if (
      direct &&
      /^\/api\/(admin\/|moonlight\/|game-session\/|game-window\/)/.test(req.routeOptions.url || '')
    )
      check(false, 404);
    req.account = await session(req.raw);
    if (scope === 'public') return;
    check(req.account, 401);
    if (scope !== 'signed') check(req.account.status === 'active');
  });
  const notices = alerts ? notifications(app, db, origin, alerts) : undefined;
  app.get('/live', { config: { scope: 'public' } }, () => ({ ok: true }));
  app.get('/ready', { config: { scope: 'public' } }, async () => {
    await db.seat();
    return { ready: true };
  });
  app.route({
    url: '/api/auth/config',
    method: 'GET',
    config: { scope: 'public' },
    handler: async (_req, reply) => {
      for (const [k, v] of nonces) if (v <= now()) nonces.delete(k);
      check(nonces.size < 5000, 429);
      const value = token(),
        nonce = digest(value);
      nonces.set(nonce, now() + 300);
      reply.header('Set-Cookie', setCookie(challenge, value, 300));
      return reply.send(direct ? { local: true, nonce } : { client, nonce });
    },
  });
  app.route({
    url: direct ? '/api/auth/local' : '/api/auth/google',
    method: 'POST',
    config: { scope: 'public' },
    handler: async (req, reply) => {
      const user = req.account;

      const nonce = digest(cookie(req.raw, challenge) || '');
      check((nonces.get(nonce) ?? 0) > now() && nonces.delete(nonce), 401);
      if (verifyLocal) await verifyLocal(body(req).password);
      const value = verifyLocal
        ? await db.signInLocal()
        : await db.signIn(await verify(body(req).credential, client, nonce));
      if (user) await db.revoke(user.sid);
      await hub.check();
      reply.header('Set-Cookie', [setCookie(key, value, 28800), setCookie(challenge, '', 0)]);
      return reply.send({ ok: true });
    },
  });
  app.route({
    url: '/api/logout',
    method: 'POST',
    config: { scope: 'signed' },
    handler: async (req, reply) => {
      const user = req.account;
      check(user, 401);

      await db.revoke(user.sid);
      await hub.check();
      reply.header('Set-Cookie', setCookie(key, '', 0));
      return reply.send({});
    },
  });
  app.route({
    url: '/api/user',
    method: 'GET',
    config: { scope: 'signed' },
    handler: async (req, reply) => {
      const user = req.account;
      check(user, 401);
      return reply.send({
        id: user.id,
        name: user.name || user.email,
        picture: user.picture,
        email: user.email,
        admin: !!user.admin,
        status: user.status,
        created: user.created,
      });
    },
  });
  app.route({
    url: '/api/account/sessions',
    method: ['GET', 'POST'],
    config: { scope: 'active' },
    handler: async (req, reply) => {
      const user = req.account;
      check(user, 401);
      if (req.method === 'POST') {
        await db.revokeOthers(user);
        await hub.check();
      }
      return reply.send({ others: await db.otherSessions(user) });
    },
  });
  app.route({
    url: '/api/authenticate',
    method: 'GET',
    config: { scope: 'active' },
    handler: async (_req, reply) => {
      return reply.send({});
    },
  });
  app.route({
    url: '/api/wake-check',
    method: 'GET',
    config: { scope: 'active' },
    handler: async (req, reply) => {
      const user = req.account;
      check(user, 401);
      const row = await db.seat();
      const mine =
        row?.sid === user.sid &&
        row.until > now() &&
        pending?.sid === user.sid &&
        pending.expires > now();

      check(req.headers.origin === origin && mine);
      return reply.send({});
    },
  });
  app.route({
    url: '/api/moonlight/pair',
    method: 'POST',
    config: { scope: 'active' },
    handler: async (req, reply) => {
      const user = req.account;
      check(user, 401);
      const room = hub.room();

      check(user.admin && pairOrigin && !room);
      const { pin, name, pairingId } = body(req);
      check(typeof pin === 'string');
      check(/^\d{4}$/.test(pin));
      const host = await state();
      check(host.state === 'running' && host.profile === 'owner' && !host.clients, 409);
      const response = await fetch(control + '/api/moonlight/pair', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(14000),
        headers: {
          Origin: pairOrigin,
          'X-HollyGaming-Session-Key': sessionKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ pin, name, pairingId }),
      });
      if (response.ok) await db.log(user.id, 'pair');
      reply.code(response.status);
      return reply.send(await response.json());
    },
  });
  app.route({
    url: '/api/admin/users',
    method: ['GET', 'POST'],
    config: { scope: 'active' },
    handler: async (req, reply) => {
      const user = req.account;
      check(user, 401);
      const post = req.method === 'POST';

      check(user.admin);
      if (post) {
        const { id, status } = body(req, accessChangeSchema);
        check((await db.user(user.sid))?.admin);
        await db.change(user, id, status);
        await hub.check();
      }
      return reply.send(await db.users());
    },
  });
  app.route({
    url: '/api/admin/desktop',
    method: 'POST',
    config: { scope: 'active' },
    handler: async (req, reply) => {
      const user = req.account;
      check(user, 401);
      const row = await db.seat();
      const mine = row?.sid === user.sid && row.until > now();
      const room = hub.room();

      check(user.admin && mine && room?.sid === user.sid && room.admin);
      const status = async (): Promise<{ handled: number; showing: boolean }> =>
        (await (
          await fetchLocal(relay + '/desktop-status', { headers: { Origin: origin } }, 1000)
        ).json()) as { handled: number; showing: boolean };
      const previous = await status();
      check(hub.room()?.sid === user.sid && (await db.user(user.sid))?.admin);
      await db.log(user.id, 'desktop');
      await state('/desktop');
      for (let i = 0; i < 8; i++) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        const current = await status();
        if (current.handled !== previous.handled) return reply.send({ showing: current.showing });
      }
      return reply.send({ showing: false });
    },
  });
  app.route({
    url: '/api/admin/takeover',
    method: 'POST',
    config: { scope: 'active' },
    handler: async (req, reply) => {
      const user = req.account;
      check(user, 401);

      check(user.admin);
      await exclusive(() => hub.takeover(user));
      return reply.send({});
    },
  });
  app.route({
    url: '/api/seat',
    method: 'GET',
    config: { scope: 'active' },
    handler: async (req, reply) => {
      const user = req.account;
      check(user, 401);
      const { host, row, room, mine, launch, reason, canEnd, revision } = await snapshot(user, req.id);
      // If Sunshine drops the socket during a desktop switch, keep reporting
      // the protected state only to the same administrator holding the seat.
      let protectedDesktop = room?.protectedDesktop;
      if (!room && user.admin && mine && host.state === 'running' && row?.game === 'desktop') {
        protectedDesktop = await windowStatus('desktop')
          .then((x) => !!x.protectedDesktop)
          .catch(() => undefined);
      }
      // Only a matching web stream identifies a connected player. A native
      // client can use the PC while an old browser still holds a reservation.
      const holder = room
        ? row?.sid === room.sid && row.uid === room.uid
          ? row
          : null
        : (launch || (host.state === 'running' && host.clients === 0)) && !host.clients
          ? row
          : null;
      return reply.send({
        state: host.state,
        busy: !!reason,
        launching: !!launch && !room && !host.clients,
        canEnd: !direct && canEnd,
        revision: !direct && canEnd ? revision : undefined,
        mine,
        watching: !!room?.watch,
        live: !!room,
        ...(user.admin
          ? {
              player: holder?.name || holder?.email || null,
              playerId: holder?.uid,
              email: holder?.email,
              picture: holder?.picture,
              connectedAt: room?.connectedAt,
              title: holder ? apps.get(room?.game ?? holder.game)?.title : null,
              clients: host.clients,
              hostId: room?.hostId,
              appId: room?.appId,
              observer: room?.watch?.sid === user.sid,
              protectedDesktop: mine || room?.watch?.sid === user.sid ? protectedDesktop : undefined,
            }
          : {}),
      });
    },
  });
  app.route({
    url: '/api/seat',
    method: 'POST',
    config: { scope: 'active' },
    handler: async (req, reply) => {
      const user = req.account;
      check(user, 401);
      const { id, acceptShared } = body(req, claimSchema);
      const mode = access(apps.get(id), user);
      check(mode && (mode !== 'shared' || acceptShared === true));
      if (notices && !user.admin) {
        const notice = {
          player: user.name?.trim().slice(0, 65) || user.email.split('@')[0] || 'Player',
          game: apps.get(id)!.title.slice(0, 110),
        };
        if (!notices.notify(user.id, notice)) return reply.code(409).send({ reason: 'cooldown' });
        const { reason } = await snapshot(user, req.id);
        if (reason || notices.gate.pending) return reply.code(409).send({ reason: reason ?? 'launch' });
        const abort = new AbortController();
        const cancel = () => abort.abort();
        reply.raw.once('close', cancel);
        if (reply.raw.destroyed) cancel();
        const result = await notices.gate.ask(notice, abort.signal);
        reply.raw.removeListener('close', cancel);
        if (result !== 'allow' && result !== 'away')
          return reply.code(409).send({ reason: 'owner-' + result });
      }
      // Never hold the gateway lock during a human decision. Recheck the
      // host, login and seat after the wait, before issuing any launch ticket.
      return await exclusive(async () => {
        const { host, row, reason } = await snapshot(user, req.id);
        if (direct && host.state === 'unavailable') return reply.code(409).send({ reason: 'offline' });
        if (reason) return reply.code(409).send({ reason });
        check(!reply.raw.destroyed, 409);
        const stopped = host.state === 'stopped';
        await db.claim(
          user,
          id,
          stopped || host.state === 'unavailable',
          stopped || row?.uid === user.id ? (row ?? undefined) : undefined,
        );
        generation = token();
        pending = { sid: user.sid, key: token(), expires: now() + 60 };
        return reply.send({ launch: pending.key });
      });
    },
  });
  app.post('/api/seat/launch', async (req, reply) => {
    const user = req.account;
    check(user, 401);
    const { launch, cancel } = body<{ launch: string; cancel: boolean }>(req);
    // An old tab must never release the next tab's launch.
    if (pending && pending.sid === user.sid && pending.key === launch && pending.expires > now()) {
      if (cancel === true) pending = undefined;
      else pending.expires = now() + 60;
    }
    return reply.send({});
  });
  if (direct)
    app.get('/api/art/:id/:file', async (req, reply) => {
      const { id, file } = req.params as { id: string; file: string };
      const image = /^sun-(\d{1,10})\.png$/.exec(file);
      check(image && apps.get(id)?.cover === file && direct.hostId !== null, 404);
      const r = await gatewayResponse('app/image?host_id=' + direct.hostId + '&app_id=' + image[1]);
      const chunks: Buffer[] = [];
      let size = 0;
      check(r.body, 404);
      for await (const part of r.body) {
        const chunk = Buffer.from(part);
        size += chunk.length;
        check(size <= 8 * 1024 * 1024, 413);
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks);
      check(bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a', 404);
      return reply.type('image/png').send(bytes);
    });
  app.route({
    url: '/api/library.json',
    method: ['GET', 'POST'],
    config: { scope: 'active' },
    handler: async (req, reply) => {
      const user = req.account;
      check(user, 401);
      const post = req.method === 'POST';

      if (post) {
        const claimed = await seat(user);
        if (direct) {
          const room = hub.room();
          check(room?.sid === user.sid && room.game === claimed.game);
        } else {
          const fg = await windowStatus(claimed.game);
          check(
            fg.id === claimed.game && fg.instance && fg.area && (await seat(user)).game === claimed.game,
          );
        }
        await db.record(user.id, claimed.game);
        return reply.send({});
      }
      const [personal, owner] = await Promise.all([
        db.played(user.id),
        user.admin ? null : db.ownerPlayed(),
      ]);
      const played = new Map(personal.map((r) => [r.game, r.at]));
      const ranks = catalogRanks(rows, owner ?? personal);
      return reply.send(
        rows
          .filter((g) => direct || (g.id !== 'desktop' && g.title !== 'Desktop'))
          .map((g) => ({
            ...g,
            playable: !!access(g, user),
            saveMode: access(g, user),
            catalogRank: ranks.get(g.id),
            lastPlayed: Math.max(user.admin ? g.lastPlayed || 0 : 0, played.get(g.id) || 0),
          })),
      );
    },
  });
  app.route({
    url: '/api/role',
    method: 'GET',
    config: { scope: 'active' },
    handler: async (_req, reply) => {
      return reply.send(await moon('role'));
    },
  });
  app.route({
    url: '/api/game-session',
    method: 'GET',
    config: { scope: 'active' },
    handler: async (_req, reply) => {
      return reply.send({ state: (await state()).state });
    },
  });
  for (const url of ['/api/game-session/start', '/api/game-session/stop'])
    app.route({
      url,
      method: 'POST',
      config: { scope: 'active' },
      handler: async (req, reply) => {
        const user = req.account;
        check(user, 401);
        return await exclusive(async () => {
          const stop = req.routeOptions.url?.endsWith('/stop');
          if (!stop) {
            // Waking a cold PC can outlast the initial minute. Only the
            // original, still-heartbeating launch may extend that claim.
            const row = await db.seat();
            check(
              !hub.room() &&
                row?.sid === user.sid &&
                row.since + 300 > now() &&
                pending?.sid === user.sid &&
                pending.expires > now(),
              409,
            );
            check(await db.renew(user.sid), 409);
            const result = await state('/start', profile(user));
            return reply.send({ state: result.state });
          }
          const { host, row, canEnd, revision, mine } = await snapshot(user, req.id);
          const expected = req.headers['x-hollyplay-seat'];
          if (expected !== undefined && expected !== revision)
            return reply.code(409).send({ reason: 'changed' });
          // Direct stream controls must still own the seat. The library uses
          // a server-issued snapshot for idle recovery and admin intervention.
          check(expected !== undefined || mine, 409);
          check(canEnd && (await db.user(user.sid))?.status === 'active', 409);
          hub.stop();
          const result =
            host.state === 'stopped'
              ? host
              : await state('/stop', profile(user)).catch(async (err: unknown) => {
                  const latest = await state();
                  if (!['stopped', 'stopping'].includes(latest.state)) throw err;
                  return latest;
                });
          pending = undefined;
          generation = token();
          if (row) await db.release(row.sid);
          return reply.send({ state: result.state });
        });
      },
    });
  app.route({
    url: '/api/hosts',
    method: 'GET',
    config: { scope: 'active' },
    handler: async (req, reply) => {
      const user = req.account;
      check(user, 401);
      await seat(user);
      return reply.send({ hosts: [await hostInfo()] });
    },
  });
  for (const url of ['/api/host', '/api/apps'])
    app.route({
      url,
      method: 'GET',
      config: { scope: 'active' },
      handler: async (req, reply) => {
        const user = req.account;
        check(user, 401);
        const q = new URL(req.url, origin).searchParams;
        const { app, current, running } = await resolve(user, Number(q.get('host_id')));
        return reply.send(
          req.routeOptions.url === '/api/apps'
            ? { apps: running && running.app_id !== app.app_id ? [app, running] : [app] }
            : { host: { current_game: current } },
        );
      },
    });
  app.route({
    url: '/api/host/cancel',
    method: 'POST',
    config: { scope: 'active' },
    handler: async (req, reply) => {
      const user = req.account;
      check(user, 401);
      const owned = await seat(user);

      const { host_id, app_id } = body<{ host_id: number; app_id?: number }>(req);
      check(Number.isInteger(host_id), 400);
      const { app, current } = await resolve(user, host_id);
      if (direct) check(app_id === app.app_id, 409);
      check(app.app_id === current && (await seat(user)).game === owned.game);
      return reply.send(await moon('host/cancel', { host_id }));
    },
  });
  app.route({
    url: '/api/game-window',
    method: 'POST',
    config: { scope: 'active' },
    handler: async (req, reply) => {
      const user = req.account;
      check(user, 401);
      const q = new URL(req.url, origin).searchParams;
      const owned = await seat(user);

      check(!q.has('id') || q.get('id') === owned.game);
      if (direct) {
        check(direct.hostId !== null, 409);
        const { app, current } = await resolve(user, direct.hostId);
        return reply.send(
          current && current === app.app_id ? { id: owned.game, instance: String(current) } : {},
        );
      }
      return reply.send(await windowStatus(owned.game));
    },
  });
  app.post('/api/game-window/focus', async (req, reply) => {
    const user = req.account;
    check(user, 401);
    const { instance } = body<{ instance: string }>(req);
    check(typeof instance === 'string' && /^[0-9]{1,10}-[0-9]{1,20}$/.test(instance), 400);
    const owned = await seat(user);
    const room = hub.room();
    check(
      owned.game === 'larpcity' &&
        room?.sid === user.sid &&
        room.uid === user.id &&
        room.game === owned.game &&
        !room.protectedDesktop,
      409,
    );
    const params = new URLSearchParams({ id: owned.game, instance });
    await fetchLocal(
      relay + '/game-window/focus?' + params.toString(),
      { method: 'POST', headers: { Origin: origin } },
      2000,
    );
    return reply.send({});
  });
  app.route({
    url: '/api/game-window/quit',
    method: 'POST',
    config: { scope: 'active' },
    handler: async (req, reply) => {
      const user = req.account;
      check(user, 401);
      const q = new URL(req.url, origin).searchParams;
      const owned = await seat(user);

      check(q.get('id') === owned.game && q.get('instance'));
      const params = new URLSearchParams({ id: owned.game, instance: q.get('instance') ?? '' });
      return reply.send(
        await (
          await fetchLocal(
            relay + '/game-window/quit?' + params.toString(),
            { method: 'POST', headers: { Origin: origin } },
            11000,
          )
        ).json(),
      );
    },
  });
  return app;
}
if (import.meta.main) {
  const e = process.env;
  function env(key: string) {
    const value = e[key];
    if (!value) throw new Error('Missing ' + key);
    return value;
  }
  const hosted = e.SELF_HOSTED === '1';
  const direct = hosted
    ? { hostId: e.SUNSHINE_ID ? Number(e.SUNSHINE_ID) : null, passwordHash: env('PASSWORD_HASH') }
    : undefined;
  if (direct && direct.hostId !== null) check(Number.isSafeInteger(direct.hostId) && direct.hostId >= 0);
  const db = openDatabase(env('DATABASE_URL'), hosted ? 'owner@hollyplay.invalid' : env('OWNER'));
  const portal = createPortal({
    db,
    direct,
    client: hosted ? '' : env('CLIENT'),
    origin: env('ORIGIN'),
    gateway: env('GATEWAY'),
    relay: hosted ? '' : env('RELAY'),
    control: hosted ? '' : env('CONTROL'),
    pairOrigin: hosted ? undefined : e.PAIR_ORIGIN,
    login: { name: env('PLAYER'), password: env('PASSWORD') },
    sessionKey: hosted ? '' : env('SESSION_KEY'),
    alerts: hosted
      ? undefined
      : {
          desktopKey: env('DESKTOP_KEY'),
          publicKey: env('VAPID_PUBLIC'),
          privateKey: env('VAPID_PRIVATE'),
        },
    library: JSON.parse(readFileSync(e.LIBRARY_FILE || '/app/library.json', 'utf8')) as Game[],
  });
  await portal.listen({ port: 8093, host: hosted ? '0.0.0.0' : '127.0.0.1' });
  process.once('SIGTERM', () => {
    void portal.close().then(() => db.close());
  });
}
