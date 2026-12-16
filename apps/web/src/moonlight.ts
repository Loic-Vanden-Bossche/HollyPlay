import { watchGamepad, moveFocus } from './controller.js';
watchGamepad((key) => {
  const modal = document.querySelector<HTMLElement>('#modal-overlay:not(.modal-disabled)');
  const current = document.activeElement;
  if (key === 'back') {
    if (modal) current?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    else document.querySelector<HTMLElement>('.hg-back')?.click();
  } else if (key === 'accept' && current instanceof HTMLElement && current !== document.body)
    current.click();
  else if (['left', 'right', 'up', 'down'].includes(key)) moveFocus(modal || document.body, key);
});
