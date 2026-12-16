import { failure, privateFetch } from '../../access';
import { Icon, type IconName } from '../../Icon';
import { Fragment, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { type Account, type Game, type Seat } from '../../types';
import { canEndSession } from '../account/activity';
import {
  direct,
  sessionEnabled,
  gameSession,
  request,
  resolveGame,
  waitForSession,
} from '../../session';
import { playable, quitGame } from '../../game';
import { art, Details } from './art';
import { Search } from './Search';

const { language, t } = window.HollyLocale;
const loader = window.hpLaunch;
export async function command(path: string, data: unknown = {}, signal?: AbortSignal): Promise<unknown> {
  const options = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal,
  };
  const r =
    path === 'auth/google'
      ? await fetch('/api/auth/google', { ...options, signal: AbortSignal.timeout(15000) })
      : await privateFetch('/api/' + path, options, path === 'seat' ? 50000 : 15000);
  if (path === 'seat' && r.status === 409) {
    const { reason } = (await r.json().catch(() => ({}))) as { reason?: string };
    const messages: Record<string, string> = {
      'owner-deny': t('The PC owner declined this request.'),
      'owner-expired': t('No reply from the PC owner. The game was not started.'),
      'owner-offline': t('Cannot reach the PC owner right now.'),
      cooldown: t('Please wait a few seconds before asking again.'),
      web: t('A web player is connected.'),
      native: t('A Moonlight device is connected.'),
      profile: t('Windows is still open for another profile. No player is connected.'),
      launch: t('Another player is starting a session.'),
      offline: t('The PC is unreachable. The previous session could not be verified.'),
      checking: t('Checking Moonlight connections. Try again in a moment.'),
    };
    throw Object.assign(
      new Error(
        messages[reason ?? ''] ?? t('Another session command is running. Try again in a moment.'),
      ),
      { reason },
    );
  }
  if (!r.ok) throw failure(r.status, r.status >= 500);
  return r.json().catch(() => {
    throw failure(0, true);
  });
}

export function dialogs(
  panel: HTMLDialogElement,
  account: Account,
  catalog: Game[],
  refresh: () => void,
) {
  const message = panel.querySelector<HTMLElement>('#status')!;
  const keyboard = panel.querySelector<HTMLElement>('#keyboard')!;
  const options = panel.querySelector<HTMLElement>('#options')!;
  const root = createRoot(options);
  const heading = panel.querySelector<HTMLElement>('#panel-title')!;
  const titleRoot = createRoot(heading);
  let items: ReactNode[] = [],
    task: AbortController | null = null,
    navigating = false;
  const observer = new MutationObserver(() => {
    if (loader.open && message.textContent) loader.status(message.textContent);
  });
  observer.observe(message, { childList: true });
  function render(content: ReactNode) {
    items.push(content);
    flushSync(() =>
      root.render(
        <>
          {items.map((item, i) => (
            <Fragment key={i}>{item}</Fragment>
          ))}
        </>,
      ),
    );
  }
  function paragraph(text: string) {
    render(<p>{text}</p>);
  }
  function option(icon: IconName, label: string, fn: () => unknown) {
    render(
      <button
        onClick={() => {
          void fn();
        }}
      >
        <Icon name={icon} />
        <span>{label}</span>
      </button>,
    );
    if (options.querySelectorAll('button').length === 1) options.querySelector('button')?.focus();
  }
  function clear() {
    items = [];
    flushSync(() => root.render(null));
    keyboard.hidden = true;
    message.textContent = '';
    panel.classList.remove('game-sheet', 'busy');
  }
  function dismiss() {
    loader.hide();
    task?.abort();
    task = null;
    panel.close();
    clear();
  }
  panel.oncancel = (e) => {
    e.preventDefault();
    dismiss();
  };
  panel.onclick = (e) => {
    if (e.target !== panel) return;
    const r = panel.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      dismiss();
  };
  const close = panel.querySelector('button')!;
  close.onclick = dismiss;
  function dialog(title: string, icon: IconName, busy = false) {
    clear();
    flushSync(() =>
      titleRoot.render(
        <>
          {!busy && <Icon name={icon} />}
          <span>{title}</span>
        </>,
      ),
    );
    panel.classList.toggle('busy', busy);
    if (!panel.open) panel.showModal();
    close.focus();
  }
  function run(title: string, operation: (signal: AbortSignal) => Promise<void>) {
    if (task) return;
    task = new AbortController();
    const { signal } = task;
    dialog(title, 'clock', true);
    void operation(signal)
      .catch((error: unknown) => {
        if (signal.aborted) return;
        message.textContent =
          error instanceof Error && error.name === 'Error'
            ? error.message
            : t('Connection interrupted.');
        if ((error as { uncertain?: boolean }).uncertain) {
          message.textContent += ' ' + t('Check the current state before trying again.');
          option('reset', t('Refresh'), () => location.reload());
        } else if ((error as { status?: number }).status === 401)
          option('account', t('Sign in again'), () => location.reload());
        else option('reset', t('Try again'), () => run(title, operation));
      })
      .finally(() => {
        if (!signal.aborted) {
          if (!navigating) loader.hide();
          panel.classList.remove('busy');
          task = null;
          refresh();
        }
      });
  }
  async function closeSession(signal: AbortSignal, revision?: string) {
    message.textContent = t('Closing session…');
    await waitForSession('stopped', await gameSession('stop', signal, revision), signal);
    signal.throwIfAborted();
  }
  function launch(
    game: Game | null,
    previous?: { hostId: number; id: number },
    accepted = false,
    desktop = false,
    reload = refresh,
  ) {
    if (game?.saveMode === 'shared' && !accepted) {
      dialog(t('Shared progress'), 'people');
      paragraph(
        t(
          'Everyone uses the same online account for this game. Other players will see your changes and progress.',
        ),
      );
      option('back', t('Cancel'), dismiss);
      option('play', t('Play on the shared account'), () => launch(game, previous, true));
      return;
    }
    // Both the admin viewer and the native handoff target the commandless Sunshine desktop.
    if (game === null && !account.admin) return;
    if (game !== null && !playable(game)) return;
    const started = Date.now();
    run(game?.title || 'Moonlight', async (signal) => {
      if (game)
        loader.show({ title: game.title, hero: game.hero && art(game, 'hero'), started }, dismiss);
      if (previous) {
        const { host } = (await (
          await request('host?' + new URLSearchParams({ host_id: String(previous.hostId) }).toString(), {
            signal,
          })
        ).json()) as { host: { current_game: number } };
        if (host.current_game === previous.id) {
          const slot = await request('seat', { signal }).then((r) => r.json() as Promise<Seat>);
          if (!slot.mine || slot.live || slot.clients || slot.launching)
            throw new Error(t('The session changed. Nothing was closed.'));
          await closeSession(signal, slot.revision);
        }
      }
      message.textContent =
        direct || account.admin
          ? t('Checking the PC…')
          : t('Checking availability and waiting for the owner if active…');
      let claim: { launch?: string };
      const retry = () => launch(game, undefined, accepted, desktop, reload);
      try {
        claim = (await command(
          'seat',
          {
            id: game === null ? 'desktop' : game.id,
            acceptShared: accepted,
          },
          signal,
        )) as { launch?: string };
      } catch (error) {
        if (
          account.admin &&
          sessionEnabled &&
          error instanceof Error &&
          ['profile', 'launch'].includes((error as { reason?: string }).reason ?? '')
        ) {
          const slot = await request('seat', { signal }).then((r) => r.json() as Promise<Seat>);
          signal.throwIfAborted();
          if (canEndSession(slot) && !slot.live && (slot.clients === 0 || slot.state === 'stopped')) {
            message.textContent = error.message;
            option('reset', t('Try again'), retry);
            option(
              'power',
              slot.state === 'stopped' ? t('Cancel launch') : t('End gaming session'),
              () => endSession(slot, reload, retry),
            );
            return;
          }
        }
        throw error;
      }
      const updateLaunch = (cancel: boolean) => {
        if (claim.launch)
          void privateFetch('/api/seat/launch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ launch: claim.launch, cancel }),
            keepalive: cancel,
            signal: AbortSignal.timeout(6000),
          }).catch(() => {});
      };
      const pulse = setInterval(() => updateLaunch(false), 15000);
      const release = () => {
        clearInterval(pulse);
        updateLaunch(true);
      };
      if (signal.aborted) {
        release();
        signal.throwIfAborted();
      }
      signal.addEventListener('abort', release, { once: true });
      window.addEventListener('pagehide', release, { once: true });
      try {
        signal.throwIfAborted();
        const { hostId, appId, apps } = await resolveGame(
          game === null ? 'Desktop' : game.launchTitle,
          message,
          signal,
        );
        signal.throwIfAborted();
        const { host } = (await (
          await request('host?' + new URLSearchParams({ host_id: String(hostId) }).toString(), {
            signal,
          })
        ).json()) as { host: { current_game: number } };
        signal.throwIfAborted();
        if (host.current_game && host.current_game !== appId) {
          loader.hide();
          const other = apps.find((a) => a.app_id === host.current_game);
          const resume = catalog.find((g) => g.launchTitle === other?.title);
          message.textContent = t('{title} is still running. Save and quit before switching games.', {
            title: resume?.title || other?.title || t('Another game'),
          });
          if (resume) option('play', t('Resume {title}', { title: resume.title }), () => launch(resume));
          if (sessionEnabled)
            option('switch', t('Switch games'), () => {
              dialog(t('Switch games?'), 'switch');
              paragraph(t('The Windows gaming session will restart. You’ll lose any unsaved progress.'));
              option('back', t('Cancel'), dismiss);
              option(
                'power',
                t('End session and prepare {title}', { title: game?.title || 'Moonlight' }),
                () => launch(game, { hostId, id: host.current_game }, accepted, desktop, reload),
              );
            });
          return;
        }
        if (desktop) {
          navigating = true;
          location.assign(
            '/stream.html?' +
              new URLSearchParams({
                hostId: String(hostId),
                appId: String(appId),
                manage: '1',
              }).toString(),
          );
          return;
        }
        if (!game) {
          message.textContent = t(
            'PC ready. Select Desktop in Moonlight to open the Windows gaming desktop.',
          );
          return;
        }

        message.textContent = t('Starting stream…');
        try {
          sessionStorage.setItem(
            'hp.launch',
            JSON.stringify({
              language,
              id: game.id,
              hostId,
              appId,
              started,
              title: game.title,
              hero: game.hero && art(game, 'hero'),
              cover: game.cover && art(game, 'cover'),
            }),
          );
        } catch {}
        navigating = true;
        location.assign(
          '/stream.html?' +
            new URLSearchParams({ hostId: String(hostId), appId: String(appId) }).toString(),
        );
      } finally {
        clearInterval(pulse);
        signal.removeEventListener('abort', release);
        window.removeEventListener('pagehide', release);
        if (!navigating && !signal.aborted) updateLaunch(true);
      }
    });
  }
  function endSession(expected: Seat, reload: () => void, retry?: () => void) {
    const cancel = expected.state === 'stopped' && !!expected.launching;
    dialog(cancel ? t('Cancel launch') : t('End session?'), 'alert');
    if (expected.player) paragraph(expected.player);
    paragraph(
      cancel
        ? t('This will release the pending launch.')
        : t('All running games will close. Save your progress first.'),
    );
    option('back', t('Cancel'), dismiss);
    option('power', cancel ? t('Confirm cancellation') : t('End session'), () =>
      run(t('Gaming session'), async (signal) => {
        try {
          const current = (await (await request('seat', { signal })).json()) as Seat;
          if (
            !canEndSession(current) ||
            current.revision !== expected.revision ||
            current.clients !== expected.clients ||
            current.state !== expected.state ||
            current.connectedAt !== expected.connectedAt ||
            current.playerId !== expected.playerId ||
            current.live !== expected.live ||
            (!account.admin && !current.mine && !current.canEnd)
          ) {
            message.textContent = t('The session changed. Nothing was closed.');
            return;
          }
          await closeSession(signal, current.revision);
          message.textContent = cancel ? t('Launch cancelled.') : t('Session ended.');
          if (retry) option('reset', t('Try again'), retry);
        } finally {
          reload();
        }
      }),
    );
  }
  function confirmAction(
    title: string,
    text: string,
    label: string,
    icon: IconName,
    perform: () => Promise<void>,
  ) {
    dialog(title, icon);
    paragraph(text);
    option('back', t('Cancel'), dismiss);
    option(icon, label, () =>
      run(title, async (signal) => {
        await perform();
        if (!signal.aborted) dismiss();
      }),
    );
  }
  function confirmQuit(game: Game | null) {
    if (!game) return;
    dialog(t('Quit game?'), 'alert');

    paragraph(
      direct
        ? 'This Sunshine app will close. You may lose unsaved progress.'
        : t('{title} will close. You may lose unsaved progress. The Windows session will stay open.', {
            title: game.title,
          }),
    );
    option('back', t('Cancel'), dismiss);
    option('exit', t('Quit game'), () =>
      run(game.title, async (signal) => {
        message.textContent = t('Closing game…');
        await quitGame(game, signal);
        if (signal.aborted) return;
        refresh();
        message.textContent = t('Game closed.');
      }),
    );
  }

  return {
    launch,
    endSession,
    dismiss,
    confirmAction,
    confirmQuit,
    search: (select: (id: string) => void) => {
      dialog(t('Search'), 'search');
      render(
        <Search
          games={catalog}
          choose={(game) => {
            if (playable(game)) launch(game);
            else {
              dismiss();
              select(game.id);
            }
          }}
        />,
      );
    },
    details: (game: Game) => {
      dialog(game.title, 'info');
      panel.classList.add('game-sheet');
      render(<Details game={game} />);
      panel.scrollTop = 0;
    },
    dispose() {
      observer.disconnect();
      task?.abort();
      titleRoot.unmount();
      root.unmount();
    },
  };
}
