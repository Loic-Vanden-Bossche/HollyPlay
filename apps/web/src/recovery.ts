import type { Seat } from './types';

export async function awaitIdle(
  read: (signal: AbortSignal) => Promise<Response>,
  deadline = AbortSignal.timeout(12000),
  wait = () => new Promise<void>((resolve) => setTimeout(resolve, 400)),
) {
  let idle = 0;
  while (!deadline.aborted) {
    try {
      const response = await read(deadline);
      if (response.status === 401 || response.status === 403) return 'home';
      const slot = response.ok ? ((await response.json()) as Seat) : null;
      if (slot?.mine === false) return 'home';
      idle = slot?.mine && slot.state === 'running' && slot.busy === false && !slot.live ? idle + 1 : 0;
      if (idle >= 2 && !deadline.aborted) return 'ready';
    } catch {
      idle = 0;
    }
    if (!deadline.aborted) await wait();
  }
  return 'busy';
}
