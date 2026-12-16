import { moveFocus, watchGamepad } from '../../controller';
const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
export function bindNavigation(
  deck: { open: boolean; control: (key: string) => void; toggle: () => void },
  setPad: (id?: string) => void,
) {
  const loader = window.hpLaunch;
  const selected = () => document.querySelector('#games [aria-current]');
  const tab = () => document.querySelector<HTMLElement>('[data-tab][aria-pressed=true]')?.dataset.tab;
  function step(n: number) {
    const games = $('#games');
    const cards = Array.from(games.querySelectorAll<HTMLButtonElement>('button'));
    cards[cards.findIndex((c) => c.hasAttribute('aria-current')) + n]?.focus({ preventScroll: true });
  }
  function control(key: string) {
    if (!document.getElementById('portal')) return;
    if (loader.open) return loader.control(key);
    if (deck.open) return deck.control(key);
    const active = document.activeElement as HTMLElement;
    const panel = $<HTMLDialogElement>('#panel'),
      keyboard = $('#keyboard'),
      options = $('#options'),
      login = $('#login'),
      games = $('#games');
    const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-tab]'));
    const direction = ['up', 'down', 'left', 'right'].includes(key);
    if (panel.open) {
      if (panel.classList.contains('game-sheet') && (key === 'down' || key === 'up')) {
        panel.scrollBy({
          top: (key === 'down' ? 1 : -1) * panel.clientHeight * 0.55,
          behavior: 'smooth',
        });
        return;
      }
      if (key === 'back') {
        if (!keyboard.hidden && options.querySelector('input[type=search]')) {
          keyboard.hidden = true;
          options.querySelector('input')?.focus();
        } else $('#close').click();
      } else if (direction) moveFocus(panel, key);
      else if (key === 'accept') {
        if (active instanceof HTMLInputElement && active.type === 'search')
          active.dispatchEvent(new Event('showkeyboard'));
        else if (active.tagName === 'BUTTON') active.click();
      }
      return;
    }
    if (!$('#welcome').hidden) {
      if (direction) moveFocus(login, key);
      if (key === 'accept') {
        if (active.tagName === 'BUTTON') active.click();
        else login.querySelector<HTMLElement>('iframe,button')?.focus();
      }
      return;
    }
    const page = document.getElementById('account-page');
    if (page) {
      if (key === 'back') $('#account-back').click();
      else if (key === 'accept' && page.contains(active)) active.click();
      else if (key === 'down' && active.closest('.profile-nav')) {
        const first = page.querySelector<HTMLElement>(
          '.profile-manage button:enabled,.profile-host button:enabled,.profile-filters [aria-pressed=true]',
        );
        first?.focus();
      } else if (direction) moveFocus(page, key);
      else if (key === 'guide' || key === 'menu') deck.toggle();
      else if (key === 'next' || key === 'previous')
        page.querySelector<HTMLButtonElement>('[data-view][aria-pressed=false]')?.click();
      return;
    }
    if ($('#library').hidden) return;
    const header = active.closest('header');
    const actions = active.closest('.actions');
    const activity = document.querySelector<HTMLButtonElement>('#session-link');
    if (activity?.offsetHeight && active.classList.contains('game') && key === 'down') {
      activity.focus({ preventScroll: true });
      return;
    }
    if (active === activity && (key === 'up' || key === 'back')) {
      games.querySelector<HTMLElement>('[aria-current]')?.focus({ preventScroll: true });
      return;
    }
    switch (key) {
      case 'accept':
        if (active.tagName === 'BUTTON') active.click();
        else if (selected()) $('#play').click();
        break;
      case 'back':
        if (tab() !== 'all') tabs[0]?.click();
        games.querySelector<HTMLElement>('[aria-current]')?.focus();
        break;
      case 'favorite':
        $('#favorite').click();
        break;
      case 'search':
        $('#search').click();
        break;
      case 'guide':
      case 'menu':
        $('#settings').click();
        break;
      case 'previous':
      case 'next': {
        const i = tabs.findIndex((t) => t.dataset.tab === tab());
        tabs[(i + (key === 'next' ? 1 : tabs.length - 1)) % tabs.length]?.click();
        games.querySelector<HTMLElement>('[aria-current]')?.focus();
        break;
      }
      case 'up':
        if (actions || header || !selected()) tabs.find((t) => t.dataset.tab === tab())?.focus();
        else ($<HTMLButtonElement>('#play').disabled ? $('#favorite') : $('#play')).focus();
        break;
      case 'down':
        if (header && selected())
          ($<HTMLButtonElement>('#play').disabled ? $('#favorite') : $('#play')).focus();
        else games.querySelector<HTMLElement>('[aria-current]')?.focus();
        break;
      case 'left':
      case 'right':
        if (header) {
          const buttons = [...header.querySelectorAll<HTMLButtonElement>('button:enabled')].filter(
            (el) => el.getClientRects().length,
          );
          buttons[buttons.indexOf(active as HTMLButtonElement) + (key === 'right' ? 1 : -1)]?.focus();
        } else if (actions) moveFocus($('.actions'), key);
        else step(key === 'right' ? 1 : -1);
    }
  }
  watchGamepad(
    (key) => {
      document.body.classList.add('pad');
      control(key);
    },
    (gamepad) => {
      setPad(gamepad?.id);
    },
  );
  window.addEventListener('pointermove', () => document.body.classList.remove('pad'));
  window.addEventListener('keydown', (event) => {
    if (deck.open || loader.open || event.defaultPrevented) return;
    if (
      event.code === 'F2' &&
      (!$('#library').hidden || document.getElementById('account-page')) &&
      !$<HTMLDialogElement>('#panel').open
    ) {
      event.preventDefault();
      if (!event.repeat) deck.toggle();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || event.target instanceof HTMLInputElement)
      return;
    if (
      (event.key === 'f' || event.key === '/' || event.code === 'KeyI') &&
      !(event.target instanceof Element && event.target.closest('#games, #library .actions'))
    )
      return;
    if (
      event.code === 'KeyI' &&
      !$('#library').hidden &&
      selected() &&
      !$<HTMLDialogElement>('#panel').open &&
      !event.repeat
    ) {
      event.preventDefault();
      $('#game-info').click();
      return;
    }
    const key = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowLeft: 'left',
      ArrowRight: 'right',
      Escape: 'back',
      f: 'favorite',
      '/': 'search',
      Enter: 'accept',
    }[event.key];
    if (!key) return;
    event.preventDefault();
    if (event.repeat && !event.key.startsWith('Arrow')) return;
    control(key);
  });

  $('#games').addEventListener(
    'wheel',
    (e) => {
      const shelf = $('#games');
      if (
        Math.abs(e.deltaY) > Math.abs(e.deltaX) &&
        !e.ctrlKey &&
        shelf.scrollWidth > shelf.clientWidth
      ) {
        e.preventDefault();
        shelf.scrollLeft += e.deltaY;
      }
    },
    { passive: false },
  );
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });
}
