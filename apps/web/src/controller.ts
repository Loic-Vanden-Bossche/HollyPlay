// The browser exposes pads only after the first interaction. Never repeat an action button.
export function watchGamepad(
  handle: (key: string) => void,
  connected: (gamepad: Gamepad | null | undefined) => void = () => {},
  readPads = navigator.getGamepads?.bind(navigator),
) {
  if (!navigator.getGamepads) return;
  const keys = [
    'accept',
    'back',
    'favorite',
    'search',
    'previous',
    'next',
    null,
    null,
    null,
    'menu',
    null,
    null,
    'up',
    'down',
    'left',
    'right',
    'guide',
  ];
  const held = new Map<string, number>();
  let active: string | undefined;
  function tick(now: number) {
    requestAnimationFrame(tick);
    if (document.hidden) {
      held.clear();
      return;
    }
    const pad = Array.from(readPads()).find((p) => p && p.connected !== false);
    if (active !== pad?.id) {
      active = pad?.id;
      held.clear();
      // The return chord may still be down when the browser finishes navigating.
      if (pad && [4, 5, 9].every((i) => pad.buttons[i]?.pressed)) {
        for (const i of [4, 5, 9]) held.set(keys[i]!, Infinity);
      }
      connected(pad);
    }
    if (!pad) return;
    const [x = 0, y = 0] = pad.axes;
    const stick =
      Math.max(Math.abs(x), Math.abs(y)) > 0.58 &&
      (Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up');
    keys.forEach((key, i) => {
      if (!key) return;
      if (!pad.buttons[i]?.pressed && key !== stick) {
        held.delete(key);
      } else if (!held.has(key) || now >= (held.get(key) ?? 0)) {
        const repeat = held.has(key);
        held.set(key, i >= 12 && i <= 15 ? now + (repeat ? 115 : 365) : Infinity);
        handle(key);
      }
    });
  }
  requestAnimationFrame(tick);
}

// For dialogs and the on-screen keyboard, follow the rendered layout at any viewport size.
export function moveFocus(root: HTMLElement, direction: string) {
  const elements = [
    ...root.querySelectorAll<HTMLElement>('button:enabled,input:enabled,a[href]'),
  ].filter((e) => e.getClientRects().length);
  const from = document.activeElement;
  if (!(from instanceof HTMLElement) || !elements.includes(from)) return elements[0]?.focus();
  const horizontal = ['left', 'right'].includes(direction);
  const sign = ['left', 'up'].includes(direction) ? -1 : 1;
  const center = (el: Element): [number, number] => {
    const { x, y, width, height } = el.getBoundingClientRect();
    const point = [x + width / 2, y + height / 2];
    return horizontal ? [point[0]!, point[1]!] : [point[1]!, point[0]!];
  };
  const [a, b] = center(from);
  let nearest,
    best = Infinity;
  for (const el of elements) {
    const [x = 0, y = 0] = center(el);
    const step = sign * (x - a);
    const score = step + 3 * Math.abs(y - b);
    if (step > 1 && score < best) {
      best = score;
      nearest = el;
    }
  }
  nearest?.focus();
}
