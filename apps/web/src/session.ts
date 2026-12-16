import { privateFetch, failure } from './access';
const { t } = window.HollyLocale;
export const direct = document.body.dataset.direct === 'true';
export const sessionEnabled = document.body.dataset.session === 'true';
const wakeOnLanEnabled = document.body.dataset.wake === 'true';
const delay = async (ms: number, signal: AbortSignal) => {
  await new Promise((resolve) => setTimeout(resolve, ms));
  signal.throwIfAborted();
};
export async function request(url: string, options: RequestInit = {}) {
  const response = await privateFetch(
    '/api/' + url,
    {
      cache: 'no-store',
      ...options,
    },
    9000,
  );
  if (!response.ok) throw failure(response.status, options.method === 'POST' && response.status >= 500);
  return response;
}

export async function gameSession(
  action?: string | null,
  signal?: AbortSignal,
  revision?: string,
): Promise<string> {
  signal?.throwIfAborted();
  let response;
  try {
    response = await privateFetch(
      '/api/game-session' + (action ? '/' + action : ''),
      {
        headers: revision ? { 'X-HollyPlay-Seat': revision } : {},
        method: action ? 'POST' : 'GET',
        cache: 'no-store',
        signal,
      },
      action ? 25000 : 6000,
    );
  } catch (error) {
    signal?.throwIfAborted();
    if (!action) return 'unavailable';
    throw error;
  }
  if (!action && [502, 503, 504].includes(response.status)) return 'unavailable';
  if (response.status === 401)
    throw Object.assign(new Error(t('Sign in to HollyPlay again.')), { status: 401 });
  if (response.status === 409) {
    const { state = '', reason } = (await response.json().catch(() => ({}))) as {
      state?: string;
      reason?: string;
    };
    if (reason === 'changed') throw new Error(t('The session changed. Nothing was closed.'));
    if (action === 'start' && ['running', 'starting'].includes(state)) return state;
    throw new Error(t('Another session command is running. Try again in a moment.'));
  }
  if (!response.ok) {
    throw failure(response.status, !!action && response.status >= 500);
  }
  const result = (await response.json().catch(() => null)) as { state?: unknown } | null;
  if (typeof result?.state !== 'string') throw failure(0, !!action);
  return result.state;
}

export async function waitForSession(target: string, state: string, signal: AbortSignal) {
  const deadline = Date.now() + 70000;
  while (state !== target) {
    if (state === 'error' || Date.now() >= deadline) {
      throw new Error(t('The Windows session didn’t reach the requested state.'));
    }
    await delay(1200, signal);
    state = await gameSession(null, signal);
  }
}

async function prepareSession(message: HTMLElement, signal: AbortSignal) {
  let state = await gameSession(null, signal);
  if (state === 'unavailable' && wakeOnLanEnabled) {
    message.textContent = t('Waking the gaming PC…');
    const wake = await privateFetch(
      '/api/game-session/wake',
      {
        method: 'POST',
        cache: 'no-store',
        signal,
      },
      8000,
    ).catch(() => undefined);
    if (wake?.status === 401)
      throw Object.assign(new Error(t('Sign in to HollyPlay again.')), { status: 401 });
    if (!wake?.ok) throw new Error(t('The Wake-on-LAN relay is unavailable. Try again in a moment.'));

    message.textContent = t('Waiting for the gaming PC to start…');
    const deadline = Date.now() + 150000;
    do {
      await delay(2500, signal);
      state = await gameSession(null, signal);
    } while (state === 'unavailable' && Date.now() < deadline);
  }
  if (state === 'unavailable')
    throw new Error(t('The gaming PC or its session service isn’t responding.'));
  if (state === 'running') return;
  message.textContent = t('Starting Windows session…');
  if (state === 'stopping') await waitForSession('stopped', state, signal);
  await waitForSession(
    'running',
    state === 'starting' ? state : await gameSession('start', signal),
    signal,
  );
}

// IDs can change after a Sunshine restart. Resolve the advertised name for each launch.
export async function resolveGame(
  title: string,
  message: HTMLElement,
  signal: AbortSignal,
  prepare = true,
) {
  if (sessionEnabled && prepare) await prepareSession(message, signal);
  message.textContent = t('Connecting to Sunshine…');
  const deadline = Date.now() + 30000;
  while (true) {
    signal.throwIfAborted();
    try {
      const snapshot = (await (await request('hosts', { signal })).text()).split('\n')[0];
      const host = (
        JSON.parse(snapshot ?? '') as { hosts: { name: string; paired: string; host_id: number }[] }
      ).hosts.find((h) => h.paired === 'Paired');
      if (host) {
        const query = new URLSearchParams({ host_id: String(host.host_id) });
        const { apps } = (await (await request('apps?' + query.toString(), { signal })).json()) as {
          apps: { title: string; app_id: number }[];
        };
        const app = apps.find((a) => a.title === title);
        if (app) return { hostId: host.host_id, appId: app.app_id, apps };
        if (apps.length)
          throw Object.assign(
            new Error(t('Game missing from Sunshine. Refresh the PC’s game catalog.')),
            { status: 404 },
          );
      }
    } catch (error) {
      if ([401, 404].includes((error as { status: number }).status)) throw error;
    }
    if (Date.now() > deadline)
      throw new Error(t('Sunshine isn’t responding. Check the gaming session and portal pairing.'));
    await delay(1500, signal);
  }
}
