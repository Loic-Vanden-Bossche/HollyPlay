import type { Game } from './types';
const { t } = window.HollyLocale;
import { direct, request } from './session.js';

export const playable = (game?: Game | null) => game?.installed === true && game.playable === true;

export async function gameWindow(id?: string | null, signal?: AbortSignal) {
  const query = id ? '?' + new URLSearchParams({ id }).toString() : '';
  return (await request('game-window' + query.toString(), { method: 'POST', signal })).json() as {
    id?: string;
    instance?: string;
    area?: number[];
    protectedDesktop?: boolean;
    canFocus?: boolean;
    launchIssue?: 'ea-busy';
  };
}

export async function quitGame(game: import('./types').Launch, signal?: AbortSignal) {
  if (!game?.id || !game.instance) throw new Error(t('Game session not found.'));
  if (direct) {
    await request('host/cancel', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host_id: game.hostId, app_id: game.appId }),
    });
    return;
  }
  const query = new URLSearchParams({ id: game.id, instance: game.instance });
  const result = await request('game-window/quit?' + query.toString(), { method: 'POST', signal });
  if (!((await result.json()) as { closed: boolean }).closed)
    throw new Error(t('The game is still running.'));
  // Store launchers detach from the game. Clear the old stream only if the app still matches.
  if (!game.hostId || !game.appId) return;
  const { host } = (await (
    await request('host?' + new URLSearchParams({ host_id: String(game.hostId) }).toString(), { signal })
  ).json()) as { host: { current_game: number } };
  if (String(host.current_game) !== String(game.appId)) return;
  const active = await gameWindow(null, signal);
  if (!active.id) {
    await request('host/cancel', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host_id: Number(game.hostId) }),
    });
  }
}

export function padHint(label: string) {
  const hint = document.createElement('kbd');
  const paths: Record<string, string> = {
    '✕': 'M7.1 7.1l9.8 9.8M16.9 7.1l-9.8 9.8',
    '◯': 'M18.5 12a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0',
    '□': 'M6.7 6.7h10.6v10.6H6.7Z',
    '△': 'M12 5.8 19 18.2H5Z',
  };
  if (paths[label] || /^[ABXY]$/.test(label)) hint.dataset.key = label;
  if (paths[label]) {
    hint.className = 'hp-face';
    hint.setAttribute('aria-label', label);
    hint.innerHTML =
      '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' +
      paths[label] +
      '" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round"/></svg>';
  } else hint.textContent = label;
  return hint;
}
