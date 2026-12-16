import { Icon } from '../../Icon';
import { useState, useRef, useEffect } from 'react';
import { playable } from '../../game';
import type { Game } from '../../types';
import { unavailable } from './art';
import { createPortal } from 'react-dom';
const { t, language, locale } = window.HollyLocale;
const normalize = (text: string) =>
  text
    .normalize('NFKD')
    .toLocaleLowerCase(locale)
    .replace(/[^\p{L}\p{N}]/gu, '');
export function Search({ games, choose }: { games: Game[]; choose: (g: Game) => void }) {
  const [query, setQuery] = useState('');
  const [upper, shift] = useState(false),
    [symbols, swap] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const keys = document.querySelector<HTMLElement>('#keyboard')!;
  const term = normalize(query);
  const results = games.filter((g) => [g.title, g.launchTitle].some((s) => normalize(s).includes(term)));
  const letters = symbols
    ? '!@#$%^&*()_-+=[]{}<>/\\|:;?.,~"\'€àéèçùêô'
    : language === 'fr'
      ? '1234567890azertyuiopqsdfghjklmwxcvbn.-@_'
      : '1234567890qwertyuiopasdfghjklzxcvbnm.-@_';

  useEffect(() => {
    const field = input.current!;
    function open() {
      keys.hidden = false;
      keys.querySelector('button')?.focus();
    }
    field.addEventListener('showkeyboard', open);
    if (document.body.classList.contains('pad')) open();
    else field.focus();
    return () => field.removeEventListener('showkeyboard', open);
  }, [keys]);
  return (
    <>
      <input
        ref={input}
        type="search"
        aria-label={t('Game title')}
        placeholder={t('Game title')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.repeat) return;
          e.preventDefault();
          if (term && results.length === 1 && results[0]) choose(results[0]);
          else e.currentTarget.parentElement?.querySelector('button')?.focus();
        }}
      />
      {results.slice(0, 5).map((g) => (
        <button key={g.id} className={playable(g) ? '' : 'archive-result'} onClick={() => choose(g)}>
          <Icon name={playable(g) ? 'play' : 'lock'} />
          <span>{g.title}</span>
          {!playable(g) && <small>{unavailable(g)}</small>}
        </button>
      ))}
      {!results.length && (
        <p className="hp-empty">
          <Icon name="search" />
          {t('No games found.')}
        </p>
      )}
      {createPortal(
        <>
          {Array.from(upper ? letters.toUpperCase() : letters, (c, i) => (
            <button key={i} onClick={() => setQuery(query + c)}>
              {c}
            </button>
          ))}
          <button className="action" onClick={() => shift(!upper)}>
            {t('Shift')}
          </button>
          <button className="action" onClick={() => swap(!symbols)}>
            {symbols ? 'ABC' : '#+='}
          </button>
          <button className="action" onClick={() => setQuery(query + ' ')}>
            {t('Space')}
          </button>
          <button className="action" onClick={() => setQuery(query.slice(0, -1))}>
            ⌫
          </button>
          <button
            className="action"
            onClick={() => {
              keys.hidden = true;
              (document.querySelector<HTMLButtonElement>('#options button') || input.current)?.focus();
            }}
          >
            OK
          </button>
        </>,
        keys,
      )}
    </>
  );
}
