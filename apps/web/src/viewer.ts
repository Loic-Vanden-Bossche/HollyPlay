import { iconElement } from './Icon';
import type { Game, Seat, Launch } from './types';
import { awaitIdle } from './recovery';
import { privateFetch } from './access';
const { t } = window.HollyLocale;
import { localizeGame } from './catalog-locale.js';
import { gameWindow, quitGame, playable } from './game.js';
import { direct, request } from './session.js';
import { watchGamepad, moveFocus } from './controller.js';
import { createDeck } from './deck.js';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const overlay = $('#modal-overlay'),
  trigger = $('#hp-menu');
const params = new URLSearchParams(location.search);
const home = () => location.replace('/hollygaming.html');
const stream = () => window.app?.getStream?.();
const loader = window.hpLaunch;
let game = loader.game;
const manage = params.has('manage') || params.has('observe');
let observing = params.has('observe');
const notice = document.createElement('aside');
notice.id = 'hp-supervision';
notice.hidden = true;
const caption = document.createElement('span');
const take = document.createElement('button');
take.append(iconElement('pad'), t('Take control'));
take.hidden = true;
const desktop = document.createElement('button');
desktop.append(iconElement('screen'), t('Show desktop'));
desktop.hidden = true;
let desktopStatus = '';
desktop.onclick = () => {
  void showDesktop();
};
async function showDesktop() {
  document.exitPointerLock?.();
  desktop.disabled = true;
  desktopStatus = t('Opening desktop…');
  caption.textContent = desktopStatus;
  try {
    const result = await privateFetch('/api/admin/desktop', {
      method: 'POST',
      signal: AbortSignal.timeout(9000),
    });
    desktopStatus =
      result.ok && ((await result.json()) as { showing: boolean }).showing
        ? t('Desktop visible')
        : t('Couldn’t confirm desktop · Try again');
  } catch {
    desktopStatus = t('Desktop unavailable');
  }
  caption.textContent = desktopStatus;
  desktop.disabled = false;
  setTimeout(() => {
    desktopStatus = '';
  }, 4000);
}
notice.append(caption, take, desktop);
document.body.append(notice);
for (const type of [
  'mousedown',
  'mouseup',
  'pointerdown',
  'pointerup',
  'click',
  'touchstart',
  'touchend',
])
  notice.addEventListener(type, (e) => e.stopPropagation());
take.onclick = () => {
  void takeover();
};
async function takeover() {
  if (!confirm(t('Disconnect the player and take control of the gaming desktop?'))) return;
  const r = await privateFetch('/api/admin/takeover', { method: 'POST' });
  if (!r.ok) return void (caption.textContent = t('Waiting for the first frame…'));
  observing = false;
  registerControllers();
  take.hidden = true;
  desktop.hidden = false;
  caption.textContent = t('Gaming desktop · Admin control');
  holdInputs(false);
}
// Never interact with an invisible Windows prompt. Only resume after a
// successful desktop probe AND fresh frames, even if the old video is still ready.
let protectedDesktop = false;
let recoveringSince = 0;
let pausedFrame: ReturnType<typeof movie> = null;
let reconnectAllowed = false;

function desktopWatch(slot: Seat) {
  reconnectAllowed =
    params.has('manage') &&
    !params.has('observe') &&
    !!slot.mine &&
    slot.state === 'running' &&
    (!!slot.live || slot.clients === 0);
  if (slot.protectedDesktop === true) {
    protectedDesktop = true;
    recoveringSince = 0;
    pausedFrame = null;
  } else if (slot.protectedDesktop === false && protectedDesktop) {
    protectedDesktop = false;
    recoveringSince = performance.now();
    pausedFrame = movie();
  }
}
function waitForDesktop() {
  if (protectedDesktop) {
    cover(t('Windows is using a protected desktop. The stream will resume when the prompt closes.'));
    return true;
  }
  if (!recoveringSince) return false;
  const frame = movie();
  if (
    frame &&
    (!pausedFrame || pausedFrame.video !== frame.video || frame.frames > pausedFrame.frames + 1)
  ) {
    recoveringSince = 0;
    pausedFrame = null;
    return false;
  }
  const stalled = performance.now() - recoveringSince > 7000;
  if (stalled && reconnectAllowed && !away) {
    // Limit automatic recovery to one attempt. A takeover cannot silently
    // reconnect as the player whose session was being observed.
    try {
      const key = 'hp.desktop.reconnect';
      if (Date.now() - Number(sessionStorage.getItem(key) || 0) > 60000) {
        sessionStorage.setItem(key, String(Date.now()));
        location.reload();
        return true;
      }
    } catch {
      /* Let the administrator retry manually. */
    }
  }
  cover(
    stalled
      ? t('The video did not resume. Reconnect to the stream.')
      : t('Restoring the Windows desktop…'),
    stalled,
  );
  return true;
}
async function supervision() {
  try {
    const r = await privateFetch('/api/seat', { cache: 'no-store', signal: AbortSignal.timeout(6000) });
    if ([401, 403].includes(r.status)) return home();
    if (!r.ok) return;
    const slot = (await r.json()) as Seat;
    if (manage) {
      desktopWatch(slot);
      if (!slot.mine && !slot.observer && performance.now() - opened > 12000) return home();
      if (protectedDesktop || recoveringSince) return;
      if (observing && slot.observer) {
        caption.textContent = t('View only · {player}', { player: slot.player ?? '' });
        take.hidden = false;
      } else if (!observing && slot.mine && slot.hostId)
        caption.textContent = desktopStatus || t('Gaming desktop · Admin control');
      else if (performance.now() - opened > 12000) return home();
      desktop.hidden = observing || !slot.mine;
      notice.hidden = false;
    } else {
      if (!slot.mine) return home();
      notice.hidden = !slot.watching;
      caption.textContent = t('The administrator is watching this session');
    }
  } catch {
  } finally {
    setTimeout(
      () => {
        void supervision();
      },
      manage ? 850 : 2000,
    );
  }
}
let volume = 100;
try {
  volume = Math.min(100, Math.max(0, Number(localStorage.getItem('hp.volume') ?? 100)));
} catch {}
function setVolume(value: number) {
  volume = value;
  let player = stream()?.getAudioPlayer?.();
  const audio = $<HTMLAudioElement>('audio');
  if (audio) audio.volume = value / 100;
  for (let depth = 0; player && depth < 8; depth++, player = player.base) {
    if (player.node?.gain) {
      player.node.gain.value = value / 100;
      break;
    }
    if (player.audioElement) {
      player.audioElement.volume = value / 100;
      break;
    }
  }
  try {
    localStorage.setItem('hp.volume', String(value));
  } catch {}
}

let waitingRelease = false,
  away = document.hidden || !document.hasFocus();
function holdInputs(hold: boolean) {
  hold ||= away || (loader.open && !loader.closing);
  document.documentElement.toggleAttribute('data-menu', hold);
  $('.hg-dualsense-usb')?.toggleAttribute('data-menu', hold);
}
const deck = createDeck(
  {
    game,
    home,
    reconnect: () => reconnect('settings'),
    setVolume,
    getVolume: () => volume,
    async fullscreen() {
      // Use the same keyboard and pointer lock lifecycle as Moonlight's fullscreen shortcut.
      if (document.fullscreenElement) {
        if (window.app?.exitFullscreen) await window.app.exitFullscreen();
        else await document.exitFullscreen();
      } else {
        if (window.app?.requestFullscreen) await window.app.requestFullscreen();
        else await document.documentElement.requestFullscreen();
        if (!document.fullscreenElement) throw new Error('Fullscreen unavailable');
      }
    },
    command: (index) =>
      document.querySelectorAll<HTMLButtonElement>('.sidebar-stream-buttons button')[index]?.click(),
    pause() {
      document.exitPointerLock?.();
      stream()?.getInput?.().raiseAllKeys?.();
      holdInputs(true);
    },
    resume() {
      waitingRelease = !!physical;
      if (!physical) holdInputs(false);
      $('#input').focus({ preventScroll: true });
    },
    async quit(target) {
      exiting = true;
      loader.show(game ?? {});
      loader.status(t('Closing game…'));
      try {
        await quitGame(target);
        home();
      } catch (error) {
        exiting = false;
        cover(t('Checking game…'));
        void checkWindow();
        throw error;
      }
    },
    async stop() {
      const host = await privateFetch(
        '/api/host?host_id=' + encodeURIComponent(params.get('hostId') ?? ''),
        {
          cache: 'no-store',
        },
      );
      if (
        !host.ok ||
        String(((await host.json()) as { host: { current_game: number } }).host.current_game) !==
          params.get('appId')
      )
        throw new Error();
      const response = await privateFetch('/api/game-session/stop', { method: 'POST' });
      if (!response.ok) throw new Error();
      home();
    },
  },
  () => activeGame,
);

// Keep overlays out of Moonlight's document-level input handlers.
for (const target of [$('#hp-deck'), trigger]) {
  for (const type of [
    'mousedown',
    'mousemove',
    'mouseup',
    'click',
    'touchstart',
    'touchend',
    'touchmove',
    'touchcancel',
    'wheel',
    'contextmenu',
    'keypress',
    'keyup',
    'paste',
  ]) {
    target.addEventListener(type, (event) => event.stopPropagation());
  }
}
const mark = new Image();
mark.src = '/hollyplay.svg';
mark.alt = '';
mark.width = 22;
mark.height = 20;
trigger.append(mark, 'Options');
trigger.onclick = () => deck.toggle();
// Keep both the browser pointer and Moonlight's local cursor out of LarpCity.
// Never move the host mouse or change pointer lock to hide a local overlay.
let pointerTimer: number | undefined;
function hideGamePointer() {
  clearTimeout(pointerTimer);
  pointerTimer = undefined;
  document.documentElement.toggleAttribute('data-pointer-idle', !manage && game?.id === 'larpcity');
}
function showGamePointer() {
  if (manage || game?.id !== 'larpcity' || away || deck.open || loader.open || keyboardVisible) return;
  document.documentElement.removeAttribute('data-pointer-idle');
  clearTimeout(pointerTimer);
  pointerTimer = window.setTimeout(hideGamePointer, 1500);
}
for (const type of ['pointermove', 'pointerdown', 'wheel'] as const)
  window.addEventListener(type, showGamePointer, { capture: true, passive: true });

let hideTimer: ReturnType<typeof setTimeout>;
function reveal() {
  trigger.classList.add('hp-visible');
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => trigger.classList.remove('hp-visible'), 3600);
}
window.addEventListener(
  'pointermove',
  (event) => {
    if (event.clientY >= innerHeight - 88 && !document.pointerLockElement && !deck.open) reveal();
  },
  { passive: true },
);
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement) reveal();
});
// Capture before Moonlight's input and document listeners. Leave local OS escape routes intact.
for (const type of ['keydown', 'keyup', 'keypress'] as const) {
  window.addEventListener(
    type,
    (event) => {
      const meta =
        event.metaKey ||
        ['Meta', 'OS'].includes(event.key) ||
        ['MetaLeft', 'MetaRight', 'OSLeft', 'OSRight'].includes(event.code);
      const shortcut =
        meta ||
        (event.ctrlKey && event.code === 'Escape') ||
        (event.altKey && ['Tab', 'Escape', 'Space', 'F4'].includes(event.code));
      if (!shortcut) return;
      event.stopImmediatePropagation();
      if (meta) event.preventDefault();
      if (type === 'keydown' && !event.repeat) stream()?.getInput?.()?.raiseAllKeys?.();
    },
    true,
  );
}
window.addEventListener(
  'keydown',
  (event) => {
    if (event.code !== 'F2' || deck.open) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) deck.toggle();
  },
  true,
);
window.addEventListener(
  'keyup',
  (event) => {
    if (event.code === 'F2') event.stopImmediatePropagation();
  },
  true,
);

// Read physical state for the menu, and give Moonlight neutral input without removing a controller.
const physical = navigator.getGamepads?.bind(navigator);
const idle = { pressed: false, touched: false, value: 0 };
function forGame(pad: Gamepad | null) {
  if (!pad || observing || (loader.open && !loader.closing)) return null;
  const held =
    away ||
    loader.open ||
    deck.open ||
    waitingRelease ||
    keyboardVisible ||
    !overlay.classList.contains('modal-disabled');
  if (!held && !pad.buttons[16]?.pressed && !(pad.buttons[8]?.pressed && pad.buttons[9]?.pressed))
    return pad;
  const buttons = Array.from(pad.buttons, (b, i) => (held || i === 16 || i === 8 || i === 9 ? idle : b));
  const axes = held ? Array.from(pad.axes, () => 0) : pad.axes;
  return new Proxy(pad, {
    get(target, key) {
      if (key === 'buttons') return buttons;
      if (key === 'axes') return axes;
      return Reflect.get(target, key, target) as unknown;
    },
  });
}
if (physical) navigator.getGamepads = () => Array.from(physical(), forGame);
function registerControllers() {
  const input = stream()?.getInput?.();
  for (const gamepad of physical?.() || []) {
    if (!gamepad || !input?.onGamepadConnect) continue;
    input.onGamepadDisconnect?.({ gamepad });
    input.onGamepadConnect(gamepad);
  }
}
let previousChord = false,
  since = 0,
  keyboardVisible = false;
let lastGuide = -Infinity;
function guide() {
  if (away) return;
  const now = performance.now();
  if (now - lastGuide > 200) deck.toggle();
  lastGuide = now;
}
window.addEventListener('hp-guide', guide);
const keyboardSelector = '.stream-keyboard-simulated:not(.hidden)';
function syncKeyboard() {
  const keyboard = $(keyboardSelector);
  if (!!keyboard === keyboardVisible) return;
  keyboardVisible = !!keyboard;
  holdInputs(keyboardVisible || deck.open || waitingRelease);
  if (keyboard) {
    for (const button of keyboard.querySelectorAll('button')) {
      if (button.textContent.trim() === 'WIN') button.disabled = true;
    }
    keyboard.querySelector<HTMLButtonElement>('button:enabled')?.focus();
  }
}
new MutationObserver(syncKeyboard).observe($('#root'), {
  subtree: true,
  childList: true,
  attributes: true,
  attributeFilter: ['class'],
});
function readPads() {
  const pads = physical();
  if (away) return [];
  if (
    pointerTimer !== undefined &&
    !deck.open &&
    Array.from(pads).some(
      (pad) =>
        pad &&
        (pad.buttons.some((button) => button.pressed) || pad.axes.some((axis) => Math.abs(axis) > 0.25)),
    )
  )
    hideGamePointer();
  if (waitingRelease) {
    if (Array.from(pads).some((p) => p?.buttons.some((b) => b.pressed))) return [];
    waitingRelease = false;
    if (!deck.open && !keyboardVisible) holdInputs(false);
  }
  const pressed = (indices: number[]) =>
    Array.from(pads).some((p) => p && indices.every((i) => p.buttons[i]?.pressed));
  const chord = pressed([8, 9]);
  if (chord && !previousChord) deck.toggle();
  previousChord = chord;
  if (!deck.open && pressed([4, 5, 9])) {
    since ||= performance.now();
    if (performance.now() - since > 1000) home();
  } else since = 0;
  return pads;
}
watchGamepad(
  (key) => {
    if (key === 'guide') return guide();
    if (deck.open) {
      if (key !== 'menu') deck.control(key);
      return;
    }
    if (loader.open) return loader.control(key);
    if (keyboardVisible) {
      const keyboard = $(keyboardSelector);
      if (key === 'back') {
        waitingRelease = true;
        window.app?.getScreenKeyboard?.().setVisible(false);
      } else if (key === 'accept' && keyboard?.contains(document.activeElement)) {
        for (const type of ['mousedown', 'mouseup'])
          document.activeElement?.dispatchEvent(new MouseEvent(type));
      } else if (keyboard && ['up', 'down', 'left', 'right'].includes(key)) moveFocus(keyboard, key);
      return;
    }
    if (overlay.classList.contains('modal-disabled')) return;
    if (key === 'accept' && overlay.contains(document.activeElement))
      (document.activeElement as HTMLElement)?.click();
    else if (['up', 'down', 'left', 'right'].includes(key)) moveFocus(overlay, key);
    else if (key === 'back' && $('.modal-video-connect')) home();
  },
  undefined,
  readPads,
);

// The gateway connects before Windows has necessarily put the game on screen.
// Keep the opaque launch screen until the foreground window AND decoded frames agree.
let activeGame: Launch | null = null,
  exiting = false,
  stableKey: string | null = null,
  firstFrame: ReturnType<typeof movie> = null,
  stableSince = 0,
  lastReady = 0,
  retryHistoryAt = 0,
  recordedInstance: string | null | undefined;
const opened = performance.now();
async function identifyGame() {
  const hostId = Number(params.get('hostId')),
    appId = Number(params.get('appId'));
  const [library, advertised] = await Promise.all([
    request('library.json'),
    request('apps?' + new URLSearchParams({ host_id: String(hostId) }).toString()),
  ]);
  const title = ((await advertised.json()) as { apps: { title: string; app_id: number }[] }).apps.find(
    (a) => Number(a.app_id) === appId,
  )?.title;
  const source = ((await library.json()) as Game[]).find((g) => playable(g) && g.title === title);
  if (!source) return null;
  const row = localizeGame(source);
  const image = (key: 'cover' | 'hero') => row[key] && '/api/art/' + row.id + '/' + row[key];
  return { hostId, appId, id: row.id, title: row.title, cover: image('cover'), hero: image('hero') };
}
function movie() {
  const video = $<HTMLVideoElement>('video');
  if (!video?.videoWidth || video.readyState < 2) return null;
  return {
    video,
    frames: video.getVideoPlaybackQuality?.().totalVideoFrames ?? video.currentTime * 30,
    time: video.currentTime,
  };
}
function crop(video: HTMLVideoElement, area: number[]) {
  if (area.length !== 4 || !area.every((n) => Number.isFinite(n) && n >= 0 && n <= 1))
    throw new Error('Invalid capture bounds');
  const [left, top, right, bottom] = area as [number, number, number, number];
  if (left === 0 && top === 0 && right === 1 && bottom === 1) {
    video.style.clipPath = '';
    return;
  }
  const scale = Math.min(video.clientWidth / video.videoWidth, video.clientHeight / video.videoHeight);
  const width = video.videoWidth * scale,
    height = video.videoHeight * scale;
  const dx = (video.clientWidth - width) / 2,
    dy = (video.clientHeight - height) / 2;
  video.style.clipPath =
    'inset(' +
    [dy + top * height, dx + (1 - right) * width, dy + (1 - bottom) * height, dx + left * width]
      .map((x) => Math.ceil(x) + 'px')
      .join(' ') +
    ')';
}
type FocusRecovery = { instance: string; attempts: number; next: number; pending: boolean };
let recovery: FocusRecovery | undefined;

function requestFocus(attempt: FocusRecovery) {
  if (
    attempt !== recovery ||
    attempt.pending ||
    away ||
    document.hidden ||
    exiting ||
    manage ||
    performance.now() < attempt.next
  )
    return;
  attempt.pending = true;
  attempt.attempts++;
  attempt.next = performance.now() + 2500;
  void request('game-window/focus', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ instance: attempt.instance }),
    signal: AbortSignal.timeout(2500),
  })
    .catch(() => {})
    .finally(() => {
      attempt.pending = false;
    });
}

function recoverWindow(instance: string) {
  if (recovery?.instance !== instance)
    recovery = { instance, attempts: 0, next: performance.now() + 1200, pending: false };
  const attempt = recovery;
  if (attempt.attempts < 3) requestFocus(attempt);
  const retry = attempt.attempts >= 3 && !attempt.pending && performance.now() >= attempt.next;
  cover(
    retry ? t('The game is running in the background.') : t('Bringing the game to the foreground…'),
    false,
    retry ? () => requestFocus(attempt) : undefined,
  );
}

function cover(reason: string, issue = false, restore?: () => void) {
  if (!loader.open || loader.closing) {
    stream()?.getInput?.()?.raiseAllKeys?.();
    document.exitPointerLock?.();
    loader.show(game || {});
  }
  stableKey = null;
  holdInputs(true);
  const stalled = !manage && performance.now() - (lastReady || opened) > 90000;
  loader.status(
    issue || restore
      ? reason
      : stalled
        ? t('The game isn’t visible yet. Check the launcher on the PC.')
        : reason,
    stalled || issue,
    restore,
  );
}
const reconnectMode = params.get('reconnect');
let waitingForVideo = 0;
function reconnect(mode: 'settings' | 'retry' | 'safe') {
  if (exiting) return;
  exiting = true;
  holdInputs(true);
  const target = new URL(location.href);
  target.searchParams.set('reconnect', mode);
  location.replace(target.href);
}

async function startPlayer() {
  // Unloading the old tab closes its socket, but Sunshine can still report
  // a client. Wait for the same lease AND an idle gateway before opening one.
  const navigation = performance.getEntriesByType('navigation')[0] as
    PerformanceNavigationTiming | undefined;
  if (!observing && (reconnectMode || navigation?.type === 'reload')) {
    loader.status(t('Waiting for the previous stream to disconnect…'));
    const recovery = await awaitIdle((signal) => privateFetch('/api/seat', { signal }, 2500));
    if (recovery === 'home') return home();
    if (recovery === 'busy')
      return loader.status(
        t('The previous connection is still busy. Try reconnecting in a moment.'),
        true,
      );
  }
  loader.status(t('Connecting to video stream…'));
  void supervision();
  const script = document.createElement('script');
  script.src = '/stream.js';
  script.onerror = () => loader.status(t('Unable to load the video player.'), true);
  script.onload = () => {
    void checkWindow();
  };
  document.body.append(script);
}

function videoStalled() {
  if (away) {
    waitingForVideo = 0;
    return false;
  }
  waitingForVideo ||= performance.now();
  if (performance.now() - waitingForVideo < 12000) return false;
  // A single automatic retry with the requested settings. Never restart a
  // game, claim a seat, or turn an observer into a player.
  if (!lastReady && reconnectMode === 'settings' && !manage) reconnect('retry');
  else if (reconnectMode === 'safe' || manage)
    loader.status(t('The video did not resume. Reconnect to the stream.'), true);
  else
    loader.status(
      t('No video received. Try a temporary 720p stream without changing your settings.'),
      true,
      () => reconnect('safe'),
      t('Try 720p'),
    );
  return true;
}

function videoReady() {
  waitingForVideo = 0;
  if (params.has('reconnect')) {
    params.delete('reconnect');
    const target = new URL(location.href);
    target.searchParams.delete('reconnect');
    history.replaceState(history.state, '', target);
  }
}

async function checkWindow() {
  if (exiting) return;
  try {
    if (manage) {
      if (waitForDesktop()) {
        waitingForVideo = 0;
        return;
      }
      if (loader.open && !movie()) {
        videoStalled();
        return;
      }
      if (movie() && loader.open && !loader.closing && !away) {
        videoReady();
        loader.hide(true);
        if (!observing && !lastReady) registerControllers();
        lastReady = performance.now();
        holdInputs(observing);
        reveal();
      }
      return;
    }
    if (!game?.id) {
      game = (await identifyGame()) ?? undefined;
      if (game) loader.paint(game);
      else return cover(t('Game not found in the library.'));
    }
    const current: Awaited<ReturnType<typeof gameWindow>> = direct
      ? { id: game.id, instance: String(game.appId), area: [0, 0, 1, 1] }
      : await gameWindow(game.id, AbortSignal.timeout(2200));
    if (exiting) return;
    if (!current.area || current.id !== game.id || current.protectedDesktop) waitingForVideo = 0;
    if (current.protectedDesktop)
      return cover(t('Windows is waiting for the host. The game will resume automatically.'));
    if (current.instance) activeGame = { ...game, instance: current.instance };
    if (
      game.id === 'larpcity' &&
      current.id === game.id &&
      current.instance &&
      !current.area &&
      current.canFocus
    ) {
      return recoverWindow(current.instance);
    }
    recovery = undefined;
    if (!current.area || current.id !== game.id) {
      if (lastReady && !current.instance && !deck.open && performance.now() - lastReady > 4500)
        return home();
      if (current.launchIssue === 'ea-busy')
        return cover(
          t('EA is open in another Windows session. Ask the host to quit EA, then relaunch the game.'),
          true,
        );
      if (!current.instance && /^ea\d+$/.test(game.id) && performance.now() - opened > 45000)
        return cover(
          t('Waiting for EA. Ask the host to check sign-in and updates on the gaming desktop.'),
          true,
        );
      if (current.id === 'larpcity' && current.instance && current.canFocus === false)
        return cover(t('Waiting for LarpCity to display the game window…'));
      return cover(current.instance ? t('Bringing the game to the foreground…') : t('Starting game…'));
    }
    const frame = movie();
    // Moonlight keeps the connection modal mounted after hiding it.
    if (!frame || (!overlay.classList.contains('modal-disabled') && $('.modal-video-connect'))) {
      if (!loader.open || loader.closing || stableKey || !waitingForVideo)
        cover(t('Connecting to video stream…'));
      videoStalled();
      return;
    }
    const key = (current.instance ?? '') + ':' + current.area.join(',');
    if (!firstFrame || firstFrame.video !== frame.video || stableKey !== key) {
      cover(t('Preparing video…'));
      stableKey = key;
      stableSince = performance.now();
      firstFrame = frame;
    }
    crop(frame.video, current.area);
    if (loader.open && !loader.closing) {
      if (
        away ||
        performance.now() - stableSince < 1350 ||
        frame.frames - firstFrame.frames < 3 ||
        frame.time - firstFrame.time < 1
      ) {
        videoStalled();
        return;
      }
      videoReady();
      hideGamePointer();
      loader.hide(true);
      if (!lastReady) registerControllers();
      holdInputs(deck.open);
      if (volume !== 100) setVolume(volume);
      reveal();
    }
    // A transient history write failure should retry even after the loader closes.
    if (
      current.instance &&
      current.instance !== recordedInstance &&
      performance.now() >= retryHistoryAt
    ) {
      const instance = current.instance;
      recordedInstance = instance;
      request('library.json', { method: 'POST', keepalive: true }).catch(() => {
        if (recordedInstance === instance) {
          recordedInstance = null;
          retryHistoryAt = performance.now() + 5000;
        }
      });
    }
    lastReady = performance.now();
  } catch {
    waitingForVideo = 0;
    if (!exiting) cover(t('Checking game window…'));
  } finally {
    if (!exiting)
      setTimeout(
        () => {
          void checkWindow();
        },
        loader.open ? 350 : 650,
      );
  }
}
holdInputs(true);
void startPlayer();
function changeFocus(unfocused: boolean) {
  if (away === unfocused) return;
  away = unfocused;
  since = 0;
  waitingRelease = !!physical;
  if (away) {
    if (!exiting && !deck.open && (!loader.open || loader.closing)) cover(t('Reconnecting to game…'));
    else stream()?.getInput?.()?.raiseAllKeys?.();
  }
  holdInputs(deck.open || keyboardVisible || waitingRelease);
}
window.addEventListener('blur', () => changeFocus(true));
window.addEventListener('focus', () => changeFocus(document.hidden));
document.addEventListener('visibilitychange', () =>
  changeFocus(document.hidden || !document.hasFocus()),
);
