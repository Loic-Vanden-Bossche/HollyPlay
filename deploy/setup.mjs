import { randomBytes, createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

export function library(apps) {
  const titles = new Set();
  return apps.map(({ title, app_id }) => {
    if (typeof title !== 'string' || !title.trim() || titles.has(title) || !Number.isSafeInteger(app_id))
      throw new Error('Use unique, non-empty application names in Sunshine.');
    titles.add(title);
    return {
      id: 'sun' + createHash('sha256').update(title).digest('hex').slice(0, 24),
      title,
      cover: 'sun-' + app_id + '.png',
      installed: true,
      playable: true,
    };
  });
}

async function* lines(response) {
  const stream = Readable.fromWeb(response.body);
  try {
    for await (const line of createInterface({ input: stream })) if (line.trim()) yield JSON.parse(line);
  } finally {
    stream.destroy();
  }
}

export async function setup(address, credentials, send = fetch, output = console.log) {
  let cookie;
  async function call(path, body, method = body ? 'POST' : 'GET') {
    const response = await send('http://gateway:8080/api/' + path, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(path === 'pair' ? 125000 : 20000),
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok)
      throw new Error('Gateway ' + path.split('?')[0] + ' failed (HTTP ' + response.status + ').');
    return response;
  }
  async function login(name, password) {
    cookie = undefined;
    for (let i = 0; ; i++) {
      try {
        const r = await call('login', { name, password });
        cookie = r.headers.get('set-cookie')?.split(';')[0];
        if (!cookie) throw new Error('The gateway did not create a session.');
        return;
      } catch (e) {
        if (i >= 25 || !(e instanceof TypeError)) throw e;
        await sleep(1000);
      }
    }
  }
  const get = async (path, body) => (await call(path, body)).json();
  await login('admin', credentials.ADMIN_PASSWORD);
  const name = 'HollyPlay Player';
  const role =
    (await get('roles')).roles.find((r) => r.name === name) ??
    (
      await get('role', {
        name,
        ty: 'User',
        default_settings: {
          dataTransport: 'websocket',
          bitrate: 18000,
          fps: 60,
          videoSize: '1080p',
          videoCodec: 'h264',
          hdr: false,
          microphone: false,
          controllerConfig: { invertAB: true, invertXY: true },
        },
        permissions: {
          allow_add_hosts: false,
          maximum_bitrate_kbps: 20000,
          allow_codec_h264: true,
          allow_codec_h265: true,
          allow_codec_av1: true,
          allow_hdr: false,
          allow_transport_webrtc: false,
          allow_transport_websockets: true,
        },
      })
    ).role;
  if (!(await get('users')).users.some((u) => u.name === 'player')) {
    await call('user', {
      name: 'player',
      password: credentials.PLAYER_PASSWORD,
      role_id: role.id,
      client_unique_id: randomBytes(8).toString('hex'),
    });
  }
  if (!address) {
    await login('player', credentials.PLAYER_PASSWORD);
    return;
  }
  let hosts;
  for await (const event of lines(await call('hosts'))) {
    hosts = event.hosts;
    break;
  }
  let host;
  for (const entry of hosts) {
    const details = (await get('host?host_id=' + entry.host_id)).host;
    if (details.address === address) {
      if (host) throw new Error('Duplicate host address.');
      host = details;
    }
  }
  host ??= (await get('host', { address, http_port: 47989 })).host;
  const { host_id } = host;
  if (!Number.isSafeInteger(host_id) || host_id < 0) throw new Error('Invalid gateway host.');
  if (host.owner !== 'Global') await call('host', { host_id, change_owner: true, owner: null }, 'PATCH');
  await login('player', credentials.PLAYER_PASSWORD);
  const details = (await get('host?host_id=' + host_id)).host;
  if (!details.server_state) throw new Error('Sunshine is offline. Check the PC address and firewall.');
  if (details.paired !== 'Paired') {
    let paired = false;
    for await (const event of lines(await call('pair', { host_id }))) {
      if (/^\d{4}$/.test(event.Pin))
        output('Enter PIN ' + event.Pin + ' in Sunshine on your gaming PC now.');
      if (event.Paired) {
        paired = true;
        break;
      }
    }
    if (!paired) throw new Error('Pairing did not complete. Check Sunshine and try again.');
  }
  const { apps } = await get('apps?host_id=' + host_id);
  return { host_id, games: library(apps) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await setup(process.argv[2], process.env);
    if (result) console.log('RESULT=' + JSON.stringify(result));
  } catch (e) {
    console.error(
      e.constructor === Error
        ? e.message
        : 'Cannot reach the gateway or Sunshine. Check the address, pairing and network.',
    );
    process.exitCode = 1;
  }
}
