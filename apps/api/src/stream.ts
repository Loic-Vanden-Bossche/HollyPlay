import { WebSocket, WebSocketServer } from 'ws';
import type { IncomingMessage, Server } from 'node:http';
import type { PostgresStore } from '@hollyplay/database';
import { requireThat } from './identity.js';
export type Account = NonNullable<Awaited<ReturnType<PostgresStore['user']>>>;
type Client = WebSocket & { sid?: string; ready?: boolean };
type Grant = { hostId: number; appId: number; cookie: string; game: string };
type StartRequest = Record<string, number> & { host_id: number; app_id: number };
interface Context {
  db: PostgresStore;
  origin: string;
  gateway: string;
  relay: string;
  session: (req: IncomingMessage) => Promise<Account | undefined>;
  exclusive: <T>(fn: () => Promise<T>) => Promise<T>;
  onConnected: () => void;
  authorize: (user: Account, r: StartRequest) => Promise<Grant>;
  recordDesktopGame: (uid: number, id: string) => Promise<void>;
  windowStatus: (
    id?: string,
  ) => Promise<{ id?: string; instance?: string; area?: number[] | null; protectedDesktop?: boolean }>;
}
export interface Room extends Omit<Grant, 'cookie'> {
  sid: string;
  uid: number;
  connectedAt: number;
  admin: boolean;
  ready: boolean;
  visibleUntil: number;
  protectedDesktop?: boolean;
  nextRecoveryRequest?: number;
  player: Client;
  upstream: WebSocket;
  watch?: Client | null;
  pad?: Client | null;
  padHost?: WebSocket;
  response?: Buffer;
  recordedInstance?: string;
}
// Moonlight Web 3.0.2 serialized ControlPacket.RequestIdr (channel 0).
// Request a fresh keyframe ourselves even when all guest inputs are suspended.
const idr = Buffer.from('00020302000000', 'hex');
const neutral = Buffer.alloc(64);
neutral.set([1, 128, 128, 128, 128, 0, 0, 0, 8]);
neutral[33] = neutral[37] = 128;
function send(ws: WebSocket, data: Buffer | string, binary = false) {
  if (ws?.readyState !== WebSocket.OPEN) return;
  if (ws.bufferedAmount > 4 * 1024 * 1024) return ws.terminate();
  ws.send(data, { binary });
}

function connect(url: string, headers = {}) {
  const ws = new WebSocket(url.replace(/^http/, 'ws'), {
    headers,
    handshakeTimeout: 8000,
    perMessageDeflate: false,
  });
  ws.on('error', () => ws.terminate());
  return ws;
}

export function streams(
  server: Server,
  {
    db,
    origin,
    session,
    authorize,
    exclusive,
    onConnected,
    relay,
    gateway,
    windowStatus,
    recordDesktopGame,
  }: Context,
) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 65536, perMessageDeflate: false });
  let live: Room | null = null;
  const valid = async (sid: string) => (await db.user(sid))?.status === 'active';
  const controls = async (sid: string) => (await valid(sid)) && (await db.seat())?.sid === sid;
  function close(room: Room | null) {
    if (!room || room !== live) return;
    live = null;

    for (const ws of [room.upstream, room.player, room.watch, room.pad, room.padHost]) ws?.terminate();
  }
  async function check() {
    const room = live;
    if (!room) return;
    const { sid, watch } = room;
    try {
      const allowed = await controls(sid);
      if (live !== room || sid !== room.sid) return;
      if (!allowed) return close(room);
      if (watch && !(await valid(watch.sid ?? ''))) watch.terminate();
      if (live === room && sid === room.sid) await db.renew(sid);
    } catch {
      console.warn(
        JSON.stringify({
          event: 'stream_closed',
          phase: 'session_validation',
          category: 'dependency_failure',
        }),
      );
      close(room);
    }
  }
  // Detect lost networks even when no controller packets are being sent.
  const alive = new WeakSet<WebSocket>();
  const ping = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      if (!alive.delete(ws)) ws.terminate();
      else ws.ping();
    }
  }, 20000);
  server.on('close', () => clearInterval(ping));
  const timer = setInterval(() => {
    void check();
  }, 3000);
  server.on('close', () => clearInterval(timer));
  // A positive window check is short-lived. Stop forwarding when the relay
  // times out, the game loses focus or the foreground is a launcher.
  async function focus(room: Room) {
    if (room !== live) return;
    let visible = false;
    try {
      const desktop = room.admin && room.game === 'desktop';
      const current = await windowStatus(desktop ? undefined : room.admin ? 'desktop' : room.game);
      if (room !== live) return;
      // The desktop viewer has no game ID. Use the relay's verified foreground
      // process, never the launcher, a background window or an observed stream.
      if (
        desktop &&
        room.ready &&
        !current.protectedDesktop &&
        current.id &&
        current.instance &&
        current.area?.length === 4 &&
        room.recordedInstance !== current.instance
      ) {
        const instance = current.instance;
        room.recordedInstance = instance;
        void recordDesktopGame(room.uid, current.id).catch(() => {
          if (room.recordedInstance === instance) room.recordedInstance = undefined;
        });
      }
      if (current.protectedDesktop) {
        room.ready = false;
        room.visibleUntil = 0;
        if (room.watch) room.watch.ready = false;
      } else if (room.protectedDesktop) {
        room.nextRecoveryRequest = undefined;
      }
      room.protectedDesktop = !!current.protectedDesktop;
      visible =
        !room.admin &&
        current.id === room.game &&
        !!current.instance &&
        current.area?.length === 4 &&
        current.area.every((n, i) => n === (i < 2 ? 0 : 1));
    } catch {
      // A failed probe must never clear a previously confirmed desktop switch.
    }
    if (room !== live) return;
    const now = Date.now();
    // A keyframe received before the foreground check is intentionally dropped.
    // Retry until one actually reaches the player, including after a reconnect.
    if (!room.admin && (!visible || room.visibleUntil <= now)) room.ready = false;
    room.visibleUntil = visible ? now + 650 : 0;
    if (!room.protectedDesktop && (room.admin || visible) && !room.ready) {
      if (!room.nextRecoveryRequest || now >= room.nextRecoveryRequest) {
        room.nextRecoveryRequest = now + 2000;
        send(room.upstream, idr, true);
      }
    }
    setTimeout(
      () => {
        void focus(room);
      },
      room.admin ? 400 : 180,
    ).unref();
  }
  async function open(ws: Client, user: Account, requested: StartRequest, grant: Grant) {
    requireThat(
      (await controls(user.sid)) &&
        (await db.renew(user.sid)) &&
        !live &&
        ws.readyState === WebSocket.OPEN,
      409,
    );
    const allowed = {
      width: 7680,
      height: 4320,
      bitrate: 20000,
      fps: 240,
      supported_codecs: 65535,
      preferred_codecs: 65535,
    };
    const request: Record<string, number | boolean> = {
      host_id: grant.hostId,
      app_id: grant.appId,
      hdr: false,
      local_audio_play_mode: false,
    };
    for (const [k, max] of Object.entries(allowed)) {
      const value = requested[k];
      requireThat(typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max);
      request[k] = value;
    }
    const upstream = connect(gateway + '/api/host/stream/web_socket', { Cookie: grant.cookie });
    const room: Room = {
      sid: user.sid,
      uid: user.id,
      connectedAt: Date.now(),
      admin: !!user.admin,
      game: grant.game,
      hostId: grant.hostId,
      appId: grant.appId,
      player: ws,
      upstream,
      visibleUntil: 0,
      ready: false,
    };
    live = room;
    onConnected();
    ws.on('close', () => {
      if (room.player === ws) close(room);
    });
    upstream.on('close', () => close(room));
    upstream.on('open', () => send(upstream, JSON.stringify({ Request: request })));
    upstream.on('message', (data: Buffer, binary) => {
      if (live !== room) return;
      if (!binary) {
        if (data.toString().includes('"Response"')) {
          room.response = data;
          void focus(room);
        }
        return send(room.player, data);
      }
      if (room.protectedDesktop) return;
      const key = data[0] === 1 && data[1] === 1;
      if (room.watch && data[0] === 1) {
        if (key) room.watch.ready = true;
        if (room.watch.ready) send(room.watch, data, true);
      }
      if (!room.admin && room.visibleUntil <= Date.now()) return;
      if (key) {
        room.ready = true;
        room.nextRecoveryRequest = undefined;
      }
      if (room.ready || data[0] === 0) send(room.player, data, true);
    });
  }
  function attach(ws: Client, user: Account, room: Room | null) {
    requireThat(user.admin && room?.response && !room.watch && room.sid !== user.sid);
    room.watch = ws;
    ws.sid = user.sid;
    ws.on('close', () => {
      if (room.watch === ws) room.watch = null;
    });
    send(ws, room.response);
    send(room.upstream, idr, true);
    Promise.resolve(db.log(user.id, 'observe', room.uid)).catch(() => ws.terminate());
  }
  async function takeover(user: Account) {
    const room = live;
    requireThat(
      user.admin && (await valid(user.sid)) && room?.watch?.sid === user.sid && room.watch.ready,
    );
    const observer = room.watch;
    await db.takeover(user, room.sid, room.uid);
    if (room !== live || observer !== room.watch || observer.readyState !== WebSocket.OPEN) {
      close(room);
      requireThat(false, 409);
    }
    const previous = room.player;
    room.pad?.terminate();
    room.padHost?.terminate();
    room.player = observer;
    room.watch = null;
    room.sid = user.sid;
    room.uid = user.id;
    room.connectedAt = Date.now();
    room.admin = true;
    room.ready = !room.protectedDesktop && !room.nextRecoveryRequest;
    previous.close(4003, 'Admin');
    room.player.on('close', () => close(room));
    send(room.upstream, idr, true);
  }
  function pad(ws: Client, user: Account) {
    const room = live;
    requireThat(room?.sid === user.sid && !room.pad);
    const host = connect(relay + '/dualsense/socket', { Origin: origin });
    room.pad = ws;
    room.padHost = host;
    const queue: [Buffer, boolean][] = [];
    host.on('open', () => {
      for (const [data, binary] of queue) send(host, data, binary);
    });
    ws.on('message', (data: Buffer, binary) => {
      if (room !== live || room.pad !== ws || room.sid !== user.sid) return;
      if (!binary || data.length !== 64 || data[0] !== 1) return ws.close(1008);
      if (
        room.protectedDesktop ||
        room.nextRecoveryRequest ||
        (!room.admin && (!room.ready || room.visibleUntil <= Date.now()))
      )
        data = neutral;
      if (host.readyState === 0 && queue.length < 8) queue.push([data, binary]);
      else send(host, data, binary);
    });
    host.on('message', (data: Buffer, binary) => send(ws, data, binary));
    host.on('close', () => ws.terminate());
    ws.on('close', () => {
      host.terminate();
      if (room.pad === ws) room.pad = null;
    });
  }
  server.on('upgrade', (req, socket, head) => {
    void (async () => {
      try {
        socket.on('error', () => socket.destroy());
        const user = await session(req);
        const observe = req.url === '/api/host/stream/web_socket?observe=1';
        const controller = ['/api/dualsense/usb', '/api/dualsense/bluetooth'].includes(req.url ?? '');
        if (
          (!relay && (controller || observe)) ||
          req.headers.origin !== origin ||
          user?.status !== 'active' ||
          (!controller && !observe && req.url !== '/api/host/stream/web_socket') ||
          ((controller || !user.admin) && !(await controls(user.sid)))
        )
          return socket.destroy();
        wss.handleUpgrade(req, socket, head, (ws) => {
          ws.on('error', () => ws.terminate());
          alive.add(ws);
          ws.on('pong', () => alive.add(ws));
          if (controller) {
            try {
              pad(ws, user);
            } catch {
              ws.close(1008);
            }
            return;
          }
          const timeout = setTimeout(() => ws.terminate(), 15000);
          ws.on('close', () => clearTimeout(timeout));
          ws.once('message', (data: Buffer, binary) => {
            void (async () => {
              try {
                requireThat(!binary && data.length < 4096);
                const { Request: r } = JSON.parse(data.toString()) as { Request: StartRequest };
                requireThat(r && (await valid(user.sid)));
                if (observe) {
                  requireThat(live?.hostId === r.host_id && live.appId === r.app_id);
                  attach(ws, user, live);
                } else {
                  await exclusive(async () => {
                    requireThat(!live);
                    const grant = await authorize(user, r);
                    requireThat(ws.readyState === WebSocket.OPEN);
                    await open(ws, user, r, grant);
                  });
                }
                clearTimeout(timeout);
                ws.on('message', (packet: Buffer, isBinary) => {
                  // Spectators never have any input route, including crafted control packets.
                  const room = live;
                  if (room?.player !== ws || room.sid !== user.sid) return;
                  if (isBinary) {
                    if (
                      room.protectedDesktop ||
                      room.nextRecoveryRequest ||
                      packet[0] !== 0 ||
                      (!room.admin && (room.visibleUntil <= Date.now() || !room.ready))
                    )
                      return;
                  } else if (packet.length > 256 || !/^\{"Stats":/.test(packet.toString())) return;
                  send(room.upstream, packet, isBinary);
                });
              } catch {
                ws.close(1008);
              }
            })();
          });
        });
      } catch {
        socket.destroy();
      }
    })();
  });
  return { check, takeover, room: () => live, stop: () => close(live) };
}
