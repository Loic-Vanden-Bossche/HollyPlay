import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PostgresStore } from '@hollyplay/database';
import { timingSafeEqual } from 'node:crypto';
import { sendNotification } from 'web-push';
import { token, requireThat as check } from './identity.js';

export type NotificationConfig = { desktopKey: string; publicKey: string; privateKey: string };
type Notice = { player: string; game: string };
type Prompt = Notice & { id: string; expires: number };
type Decision = 'allow' | 'away' | 'deny' | 'expired' | 'cancelled' | 'offline';

// The single access replica owns one pending decision. It is not a seat and
// cannot wake the machine, start a stream or make a previous grant reusable.
export class DesktopGate {
  private waiter?: (prompt: Prompt | null) => void;
  private current?: { prompt: Prompt; finish: (decision: Decision) => void };
  private lastContact = 0;
  private activeUntil: number;
  constructor(
    private timeout = 32000,
    private clock: () => number = Date.now,
  ) {
    // Don't infer absence immediately when a new replica has no history.
    // The first authenticated poll supersedes this bounded startup guard.
    this.activeUntil = clock() + 300000;
  }
  get connected() {
    return this.lastContact > 0 && this.clock() - this.lastContact < 30000;
  }
  get pending() {
    return !!this.current;
  }
  poll(active: boolean, signal: AbortSignal) {
    this.lastContact = this.clock();
    this.activeUntil = active ? this.clock() + 300000 : 0;
    this.waiter?.(null);
    if (this.current) return Promise.resolve(this.current.prompt);
    return new Promise<Prompt | null>((resolve) => {
      const end = () => finish(null);
      const timer = setTimeout(end, 18000);
      const finish = (prompt: Prompt | null) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', end);
        if (this.waiter === finish) this.waiter = undefined;
        resolve(prompt);
      };
      this.waiter = finish;
      signal.addEventListener('abort', end, { once: true });
      if (signal.aborted) end();
    });
  }
  decide(id: string, decision: Decision) {
    const item = this.current;
    if (!item || item.prompt.id !== id || item.prompt.expires <= this.clock()) return false;
    this.lastContact = this.clock();
    if (decision === 'away') this.activeUntil = 0;
    item.finish(decision);
    return true;
  }
  ask(notice: Notice, signal: AbortSignal) {
    check(!this.pending, 409);
    if (!this.connected && !this.waiter)
      return Promise.resolve<Decision>(this.clock() < this.activeUntil ? 'offline' : 'away');
    const prompt = { ...notice, id: token(), expires: this.clock() + this.timeout };
    return new Promise<Decision>((resolve) => {
      const abort = () => finish('cancelled');
      const timer = setTimeout(() => finish('expired'), this.timeout);
      const finish = (decision: Decision) => {
        if (this.current?.prompt !== prompt) return;
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        this.current = undefined;
        resolve(decision);
      };
      this.current = { prompt, finish };
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      else this.waiter?.(prompt);
    });
  }
}

export function endpointOf(value: unknown) {
  check(typeof value === 'string' && value.length < 2048, 400);
  const url = URL.parse(value);
  check(
    url &&
      url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      !url.hash &&
      url.pathname.length > 1,
    400,
  );
  const host = url.hostname;
  check(
    [
      'fcm.googleapis.com',
      'updates.push.services.mozilla.com',
      'web.push.apple.com',
      'wns.windows.com',
    ].includes(host) ||
      /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:notify\.windows\.com|push\.apple\.com|wns\.windows\.com)$/.test(
        host,
      ),
    400,
  );
  return url.href;
}

export function notifications(
  app: FastifyInstance,
  db: PostgresStore,
  origin: string,
  config: NotificationConfig,
) {
  const gate = new DesktopGate();
  const expected = Buffer.from(config.desktopKey);
  check(expected.length >= 32);
  function verify(req: FastifyRequest) {
    const key = Buffer.from(String(req.headers['x-hollyplay-desktop'] ?? ''));
    check(key.length === expected.length && timingSafeEqual(key, expected));
  }
  app.get('/api/owner/next', { config: { scope: 'public' } }, async (req, reply) => {
    verify(req);
    const stop = new AbortController();
    reply.raw.once('close', () => stop.abort());
    const prompt = await gate.poll(req.headers['x-hollyplay-active'] === '1', stop.signal);
    return { prompt };
  });
  app.post('/api/owner/decision', { config: { scope: 'public' } }, (req, reply) => {
    verify(req);
    const data = req.body as { id?: string; decision?: Decision };
    check(
      data?.id && data.decision && ['allow', 'away', 'deny', 'expired'].includes(data.decision),
      400,
    );
    check(gate.decide(data.id, data.decision), 409);
    return reply.send({ ok: true });
  });
  app.get('/api/admin/notifications', (req, reply) => {
    check(req.account?.admin);
    return reply.send({ publicKey: config.publicKey, desktop: gate.connected });
  });
  app.post('/api/admin/notifications', async (req) => {
    const user = req.account;
    check(user?.admin);
    const data = req.body as {
      endpoint?: unknown;
      keys?: { auth?: string; p256dh?: string };
      lang?: string;
      remove?: boolean;
      status?: boolean;
    };
    const endpoint = endpointOf(data?.endpoint);
    if (data.status === true)
      return { enabled: (await db.pushDevices()).some((d) => d.endpoint === endpoint) };
    if (data.remove === true) await db.setPush(user, endpoint);
    else {
      const { auth, p256dh } = data.keys ?? {};
      check(
        typeof auth === 'string' &&
          /^[\w-]{22}$/.test(auth) &&
          typeof p256dh === 'string' &&
          /^[\w-]{87}$/.test(p256dh) &&
          Buffer.from(p256dh, 'base64url')[0] === 4,
        400,
      );
      await db.setPush(user, endpoint, { auth, p256dh, lang: data.lang === 'fr' ? 'fr' : 'en' });
    }
    return { enabled: !data.remove };
  });
  const vapidDetails = { subject: origin, publicKey: config.publicKey, privateKey: config.privateKey };
  async function notify(notice: Notice) {
    const devices = await db.pushDevices();
    await Promise.allSettled(
      devices.map(async ({ endpoint, auth, p256dh, lang }) => {
        try {
          await sendNotification(
            { endpoint, keys: { auth, p256dh } },
            JSON.stringify({ ...notice, lang }),
            { vapidDetails, TTL: 120, urgency: 'high', timeout: 6000 },
          );
        } catch (error) {
          const code = (error as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await db.removeStalePush(endpoint, auth);
          else console.warn('Push delivery failed', code ?? 'transport');
        }
      }),
    );
  }
  const last = new Map<number, { until: number; game: string }>();
  return {
    gate,
    notify(user: number, notice: Notice) {
      const now = Date.now();
      const prev = last.get(user);
      if (prev && prev.until > now && prev.game === notice.game) return false;
      last.set(user, { until: now + 10000, game: notice.game });
      void notify(notice).catch(() => console.warn('Push storage unavailable'));
      return true;
    },
  };
}
