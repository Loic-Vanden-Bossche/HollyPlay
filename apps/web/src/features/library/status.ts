import type { Game, Seat } from '../../types';
import { request, resolveGame } from '../../session';
import { activityOf } from '../account/activity';
import { gameWindow, playable } from '../../game';
const { t } = window.HollyLocale;
export async function status(catalog: Game[]) {
  const slot = await request('seat')
    .then((r) => r.json() as Promise<Seat>)
    .catch(() => null);
  const activity = activityOf(slot);
  const labels = {
    web: t('Live'),
    native: t('Moonlight app'),
    launching: t('Launch in progress'),
    reserved: t('Session on standby'),
    idle: t('No player connected'),
    free: t('PC available'),
    starting: t('Starting up'),
    stopping: t('Shutting down'),
    checking: t('Checking the PC…'),
    offline: document.body.dataset.wake === 'true' ? t('Wake on launch') : t('PC offline'),
  };
  const result: { label: string; online: boolean; game: Game | null; activity?: Seat } = {
    label:
      slot?.busy && !slot.player && !slot.clients && activity === 'idle'
        ? t('PC in use')
        : labels[activity],
    activity:
      slot && ['web', 'native', 'reserved', 'idle', 'launching'].includes(activity) ? slot : undefined,
    online: activity !== 'checking' && activity !== 'offline',
    game: null,
  };
  if (slot?.state === 'running' && slot.mine) {
    try {
      const current = await gameWindow(),
        game = catalog.find((g) => g.id === current.id);
      if (game && playable(game) && current.instance) {
        result.game = { ...game, instance: current.instance };
        if (current.area && last !== current.instance) {
          await request('library.json', { method: 'POST' });
          last = current.instance;
        }
        const { hostId, appId } = await resolveGame(
          game.launchTitle,
          document.createElement('span'),
          AbortSignal.timeout(6000),
          false,
        );
        Object.assign(result.game, { hostId, appId });
      }
    } catch {
      /* The next poll reconciles a host transition. */
    }
  }
  return result;
}
let last: string | undefined;
