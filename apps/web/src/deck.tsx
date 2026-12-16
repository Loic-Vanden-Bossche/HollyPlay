import { Icon as Glyph } from './Icon';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { moveFocus } from './controller';
import { padHint } from './game';
import type { Launch as Game } from './types';
import { DualSense, Options, Tile, Volume, type Role, type Viewer } from './features/settings/Options';
import { direct } from './session';
import { privateFetch } from './access';
const { t } = window.HollyLocale;
export function createDeck(viewer: Viewer | null, getActive: () => Game | null) {
  const live = !!viewer;
  const panel = document.createElement('dialog');
  panel.id = 'hp-deck';
  panel.ariaLabel = t('HollyPlay settings');
  document.body.append(panel);
  const root = createRoot(panel);
  let page = 0,
    role: Role | undefined,
    confirming: 'quit' | 'stop' | null = null,
    saving = false,
    timer: number | undefined;
  const sectionIcons = ['grid', 'screen', 'pad', 'bluetooth'] as const;
  const sections = [live ? 'Session' : t('General'), t('Video'), t('Controls')];
  if (live && document.querySelector('#dualsense-toggle')) sections.push('DualSense');
  const find = <T extends HTMLElement = HTMLElement>(s: string) => panel.querySelector<T>(s)!;
  // Measure the natural page independently of the animated frame. This also
  // covers late video settings, help text wrapping and the reset button.
  const sizing = new ResizeObserver(([entry]) => {
    if (!entry || !panel.open) return;
    find('.hp-stage').style.height = entry.contentRect.height + 'px';
  });
  const announce = (message: string) => {
    find('.hp-note').textContent = message;
  };
  const native = (id: string) => () => {
    close();
    document.getElementById(id)?.click();
  };
  async function fullscreen() {
    try {
      if (viewer?.fullscreen) await viewer.fullscreen();
      else if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
      close();
    } catch {
      announce(t('Click Full screen or press F11 to enter full screen.'));
    }
  }

  function confirm(action: 'quit' | 'stop') {
    if (action === 'quit' && !getActive()?.instance)
      return announce(t('The game window hasn’t been detected yet.'));
    confirming = action;
    draw();
    announce('');
    find('.hp-accent').focus();
  }
  async function finish() {
    if (!viewer || saving) return;
    saving = true;
    const quitting = confirming === 'quit';
    announce(quitting ? t('Closing game…') : t('Ending session…'));
    try {
      if (quitting) {
        const game = getActive();
        if (!game?.instance) throw new Error();
        await viewer.quit(game);
      } else await viewer.stop();
    } catch {
      announce(
        quitting
          ? t('Couldn’t confirm that the game closed. Check your library.')
          : t('Couldn’t end the session. Return to the library to manage it.'),
      );
    } finally {
      saving = false;
    }
  }
  function start() {
    if (confirming)
      return (
        <>
          <p>
            {confirming === 'quit'
              ? direct
                ? 'Quit this Sunshine app? You may lose unsaved progress.'
                : t('Quit {title}? You may lose unsaved progress. The Windows session will stay open.', {
                    title: getActive()?.title ?? '',
                  })
              : t(
                  'End the Windows gaming session? All games will close and you may lose unsaved progress.',
                )}
          </p>
          <Tile label={t('Cancel')} icon="back" action={() => show(0)} style="hp-accent" />
          <Tile
            label={confirming === 'quit' ? t('Confirm quit') : t('End session')}
            icon="exit"
            action={finish}
            style="hp-danger"
          />
        </>
      );
    if (!viewer)
      return (
        <>
          {!document.getElementById('native')?.hidden && (
            <Tile label={t('Moonlight app')} icon="moon" action={native('native')} style="hp-accent" />
          )}
          {getActive() && (
            <Tile
              label={t('Quit game')}
              icon="exit"
              action={native('quit-game')}
              style="hp-wide hp-danger"
            />
          )}
          <Tile label={t('My account')} icon="account" action={native('account')} />
          <Tile label={t('Full screen')} icon="full" action={fullscreen} />
          <Tile label={t('Advanced settings')} icon="tune" action={() => show(1)} />
        </>
      );
    return (
      <>
        <Volume viewer={viewer} />
        <Tile label={t('Resume')} icon="play" action={close} style="hp-accent" />
        <Tile
          label={document.fullscreenElement ? t('Windowed mode') : t('Full screen')}
          icon="full"
          action={fullscreen}
        />
        <Tile
          label={t('Statistics')}
          icon="stats"
          action={() => {
            viewer.command(4);
            close();
          }}
        />
        <Tile label={t('Library')} icon="library" action={viewer.home} />
        <Tile label={t('Quit game')} icon="exit" style="hp-danger" action={() => confirm('quit')} />
        {!direct && (
          <Tile
            label={t('End Windows session')}
            icon="power"
            style="hp-wide hp-end"
            action={() => confirm('stop')}
          />
        )}
      </>
    );
  }
  function draw() {
    const pad = Array.from(navigator.getGamepads?.() ?? []).find(Boolean);
    const sony = /sony|dualsense|wireless controller|054c/i.test(pad?.id ?? '');
    const hints = pad
      ? [
          [sony ? 'L1 / R1' : 'LB / RB', t('Tabs')],
          [sony ? '✕' : 'A', t('Select')],
          [sony ? '◯' : 'B', t('Back')],
        ]
      : [
          ['← →', t('Adjust')],
          [t('Enter'), t('Select')],
          [t('Esc'), t('Back')],
        ];
    flushSync(() =>
      root.render(
        <>
          <div className="hp-grip" />
          <div className="hp-head">
            {viewer?.game?.cover && <img alt="" src={viewer.game.cover} />}
            <div className="hp-info">
              <div className="hp-brand">HollyPlay</div>
              <strong>{viewer?.game?.title || (live ? t('Now playing') : t('Settings'))}</strong>
            </div>
            <button className="hp-done" aria-label={t('Close settings')} onClick={close}>
              <Glyph name="close" />
            </button>
          </div>
          <div className="hp-tabs">
            {sections.map((label, i) => (
              <button key={i} aria-pressed={i === page} onClick={() => show(i)}>
                <Glyph name={sectionIcons[i]!} />
                {label}
              </button>
            ))}
          </div>
          <div className="hp-stage">
            <div className="hp-page">
              <div className="hp-content" data-page={page} key={String(page) + String(confirming)}>
                {page === 0 ? (
                  start()
                ) : page === 3 ? (
                  <DualSense />
                ) : (
                  <Options
                    video={page === 1}
                    viewer={viewer}
                    role={role}
                    announce={announce}
                    close={close}
                  />
                )}
              </div>
              <p className="hp-note" role="status" />
            </div>
          </div>
          <div className="hp-foot">
            {hints.map(([key = '', label]) => (
              <span
                key={key}
                ref={(node) => {
                  if (node) node.replaceChildren(padHint(key), label ?? '');
                }}
              />
            ))}
          </div>
        </>,
      ),
    );
  }
  function show(index: number) {
    page = (index + sections.length) % sections.length;
    confirming = null;
    clearInterval(timer);
    draw();
    const content = find('.hp-content'),
      tabs = find('.hp-tabs');
    if (page === 3) timer = window.setInterval(draw, 350);
    announce(
      [
        live
          ? direct
            ? 'Choose Library to disconnect. Quit the Sunshine app before starting another game.'
            : t('Your game stays open for ten minutes after the last player disconnects.')
          : t(
              'In a game, open this panel with PS, Xbox, View + Menu, F2, or the button at the bottom of the screen.',
            ),
        live
          ? t('Video changes take effect when you reconnect.')
          : t('Changes take effect the next time you launch a game.'),
        live
          ? t('Press Esc to release the pointer or F2 to open settings.')
          : t('These settings apply to your controller in the game.'),
        content.children.length
          ? t('Allow USB or Bluetooth access in your browser the first time you connect.')
          : t('WebHID is unavailable. Use Chrome or Edge for DualSense effects.'),
      ][page] ?? '',
    );
    panel.scrollTop = 0;
    (
      (content.querySelector('.hp-accent') ||
        content.querySelector('button:not([disabled])') ||
        tabs.children[page]) as HTMLElement
    ).focus({ preventScroll: true });
  }
  function close() {
    if (!panel.open) return;
    clearInterval(timer);
    sizing.disconnect();
    panel.close();
    viewer?.resume();
  }
  async function toggle() {
    if (panel.open) return close();
    viewer?.pause();
    panel.querySelector<HTMLElement>('.hp-stage')?.style.removeProperty('height');
    panel.showModal();
    show(0);
    sizing.observe(find('.hp-page'));
    if (!role) {
      try {
        const response = await privateFetch('/api/role', { cache: 'no-store' });
        if (response.ok) role = ((await response.json()) as { role: Role }).role;
      } catch {}
      if (panel.open && page === 1) show(1);
      if (!role && panel.open)
        announce(t('Account settings are unavailable. Close and reopen settings.'));
    }
  }
  function control(key: string) {
    const content = find('.hp-content');
    const active = document.activeElement as HTMLElement & { adjust?: (delta: number) => void };
    if (key === 'guide' || key === 'menu') return close();
    if (key === 'back') return confirming ? show(0) : close();
    if (key === 'previous' || key === 'next') return show(page + (key === 'next' ? 1 : -1));
    if (key === 'accept') {
      if (active.tagName === 'BUTTON') active.click();
      return;
    }
    if (!['left', 'right', 'up', 'down'].includes(key)) return;
    if (active.adjust && ['left', 'right'].includes(key)) return active.adjust(key === 'left' ? -1 : 1);
    if (active.classList.contains('hp-choice') && ['up', 'down'].includes(key)) {
      const choices = [...content.querySelectorAll('button')];
      const next = choices[choices.indexOf(active as HTMLButtonElement) + (key === 'down' ? 1 : -1)];
      if (next) return next.focus();
    }
    moveFocus(panel, key);
  }
  panel.oncancel = (event) => {
    event.preventDefault();
    control('back');
  };
  panel.onclick = (event) => {
    if (event.target !== panel) return;
    const r = panel.getBoundingClientRect();
    if (
      event.clientY < r.top ||
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY > r.bottom
    )
      close();
  };
  panel.onkeydown = (event) => {
    event.stopPropagation();
    const key = {
      Escape: 'back',
      ArrowLeft: 'left',
      ArrowRight: 'right',
      ArrowUp: 'up',
      ArrowDown: 'down',
      Enter: 'accept',
      PageDown: 'next',
      PageUp: 'previous',
      F2: 'menu',
    }[event.key];
    if (!key) return;
    event.preventDefault();
    if (!event.repeat || event.key.startsWith('Arrow')) control(key);
  };
  return {
    toggle: () => {
      void toggle();
    },
    control,
    close,
    get open() {
      return panel.open;
    },
  };
}
