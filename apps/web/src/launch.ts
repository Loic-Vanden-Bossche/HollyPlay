import type { Launch } from './types';
// Synchronous on the viewer page, before Moonlight can paint a single frame.
(() => {
  const { t } = window.HollyLocale;
  const panel = document.createElement('dialog');
  panel.id = 'hp-launch';
  panel.ariaLabel = t('Launching game');
  panel.innerHTML =
    '<div class="hp-panorama"></div><div class="hp-stage"><div class="hp-brand">HollyPlay</div><h1></h1><div class="hp-track"></div><div class="hp-phase" role="status"></div><div class="hp-choices"><button type="button" hidden></button><button type="button"></button></div></div>';
  document.body.append(panel);
  const retry = panel.querySelector('button')!,
    cancel = panel.querySelector<HTMLButtonElement>('button:last-child')!;
  retry.textContent = t('Try again');
  cancel.textContent = t('Cancel');
  const phase = panel.querySelector<HTMLElement>('.hp-phase')!;
  const viewer = document.body.classList.contains('stream');
  const home = () => location.replace('/hollygaming.html');
  cancel.onclick = home;
  const reload = () => location.reload();
  retry.onclick = reload;
  panel.oncancel = (event) => {
    event.preventDefault();
    cancel.click();
  };
  for (const type of [
    'mousedown',
    'mouseup',
    'mousemove',
    'keydown',
    'keyup',
    'keypress',
    'wheel',
    'touchstart',
    'touchend',
    'touchmove',
  ]) {
    panel.addEventListener(type, (event) => event.stopPropagation());
  }
  let current: Launch | undefined;
  function paint(game: Partial<Launch>) {
    current = game.id && game.title ? (game as Launch) : undefined;
    panel.querySelector('h1')!.textContent = game.title || t('Gaming session');
    if (game.hero && /^\/api\/art\/[a-z0-9]+\/[\w-]+\.jpg$/.test(game.hero))
      panel.style.setProperty('--panorama', 'url("' + game.hero + '")');
    else panel.style.removeProperty('--panorama');
    panel.style.setProperty('--elapsed', Math.min(0, (game.started || Date.now()) - Date.now()) + 'ms');
  }
  function show(game: Partial<Launch> = {}, onCancel?: () => void) {
    if (viewer) document.documentElement.removeAttribute('data-game-visible');
    paint(game);
    cancel.onclick = onCancel || home;
    retry.hidden = true;
    cancel.textContent = t('Back to library');
    phase.textContent = viewer ? t('Connecting to game…') : t('Preparing session…');
    panel.classList.remove('leaving');
    document.documentElement.setAttribute('data-loading', '');
    if (!panel.open) panel.showModal();
  }
  function hide(fade = false) {
    if (viewer) document.documentElement.setAttribute('data-game-visible', '');
    const finish = () => {
      panel.close();
      document.documentElement.removeAttribute('data-loading');
    };
    if (!fade || matchMedia('(prefers-reduced-motion: reduce)').matches) return finish();
    panel.classList.add('leaving');
    setTimeout(() => {
      if (panel.classList.contains('leaving')) finish();
    }, 420);
  }
  function status(text: string, failed = false, action?: () => void, actionLabel?: string) {
    if (phase.textContent !== text) phase.textContent = text;
    const label = actionLabel ?? (action ? t('Restore game window') : t('Try again'));
    if (retry.textContent !== label) retry.textContent = label;
    retry.onclick = action ?? reload;
    retry.hidden = !failed && !action;
  }
  function control(key: string) {
    if (key === 'back') cancel.click();
    if (key === 'left' && !retry.hidden) retry.focus();
    if (key === 'right') cancel.focus();
    if (key === 'accept' && panel.contains(document.activeElement))
      (document.activeElement as HTMLElement)?.click();
  }
  window.hpLaunch = {
    show,
    hide,
    status,
    control,
    paint,
    get open() {
      return panel.open;
    },
    get closing() {
      return panel.classList.contains('leaving');
    },
    get game() {
      return current;
    },
  };
  if (viewer) {
    const params = new URLSearchParams(location.search);
    let game;
    try {
      const saved = JSON.parse(sessionStorage.getItem('hp.launch') ?? 'null') as Launch | null;
      if (
        saved?.language === window.HollyLocale.language &&
        String(saved.appId) === params.get('appId') &&
        String(saved.hostId) === params.get('hostId')
      )
        game = saved;
    } catch {}
    show(game || {});
    setTimeout(() => {
      if (panel.open && retry.hidden)
        status(
          t('The game is taking longer than usual to start. Check whether it can launch on the PC.'),
          true,
        );
    }, 120000);
  }
})();
