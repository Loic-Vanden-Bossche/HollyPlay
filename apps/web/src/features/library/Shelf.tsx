import { Icon, type IconName } from '../../Icon';
import { memo, useState, useLayoutEffect, useRef, type ReactNode, type CSSProperties } from 'react';
import type { Game } from '../../types';
export interface Behavior {
  select: (game: Game, reveal?: boolean) => void;
  launch: (game: Game) => void;
  art: (game: Game, kind: 'cover' | 'logo') => string;
  unavailable: (game: Game) => string;
  checkLogoContrast: (image: HTMLImageElement) => void;
}

type CardProps = { game: Game; index: number; current: boolean; favorite: boolean; behavior: Behavior };
export const Card = memo(function Card({ game, index, favorite, current, behavior }: CardProps) {
  const [failed, setFailed] = useState(false);
  const [caption, edition] = game.coverCaption?.split(' · ', 2) ?? [];
  const playable = game.installed && game.playable;
  const gamepad = () => document.body.classList.contains('pad');
  return (
    <button
      type="button"
      className={caption ? 'game localized-cover' : 'game'}
      style={{ '--index': Math.min(index, 8) } as CSSProperties}
      aria-label={playable ? game.title : game.title + ' · ' + behavior.unavailable(game)}
      aria-current={current || undefined}
      aria-disabled={playable ? undefined : true}
      onPointerMove={(e) => {
        if (
          e.pointerType === 'mouse' &&
          !e.currentTarget.parentElement?.contains(document.activeElement) &&
          !e.currentTarget.hasAttribute('aria-current') &&
          (e.movementX || e.movementY)
        )
          behavior.select(game);
      }}
      onFocus={(e) => behavior.select(game, e.currentTarget.matches(':focus-visible') || gamepad())}
      onClick={() => {
        if (!current) behavior.select(game);
        if (playable) behavior.launch(game);
      }}
    >
      <span>{game.title}</span>
      {game.cover && !failed && (
        <img
          alt=""
          loading={index < 8 ? 'eager' : 'lazy'}
          decoding="async"
          src={behavior.art(game, 'cover')}
          onError={() => setFailed(true)}
        />
      )}
      {caption && (
        <strong>
          {caption}
          {edition && <small>{edition}</small>}
        </strong>
      )}
      {!playable && <Icon name="lock" />}
      {favorite && <Icon name="heart" />}
    </button>
  );
});

// Preserve the full scroll extent without mounting thousands of buttons.
// Keep the selection and its neighbors mounted even during a jump from search.
export function Shelf({
  games,
  index,
  favorites,
  behavior,
}: {
  games: Game[];
  index: number;
  favorites: Set<string>;
  behavior: Behavior;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [windowStart, setWindowStart] = useState(0);
  const [count, setCount] = useState(24);
  const large = games.length > 100;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !large) return;
    function measure() {
      if (!el) return;
      const card = el.querySelector<HTMLElement>('.game');
      if (!card?.offsetWidth) return;
      const step = parseFloat(getComputedStyle(card).width) + parseFloat(getComputedStyle(el).columnGap);
      setWindowStart(Math.floor(el.scrollLeft / step));
      setCount(Math.ceil(el.clientWidth / step));
    }
    const resize = new ResizeObserver(measure);
    resize.observe(el);
    el.addEventListener('scroll', measure);
    measure();
    return () => {
      resize.disconnect();
      el.removeEventListener('scroll', measure);
    };
  }, [large, games]);
  const children: ReactNode[] = [];
  let cursor = 0;
  function space(until: number) {
    const skip = until - cursor;
    if (skip > 0)
      children.push(
        <span
          key={'gap-' + cursor}
          aria-hidden="true"
          style={{ flex: '0 0 calc(' + skip + ' * var(--card) + ' + (skip - 1) + ' * var(--gap))' }}
        />,
      );
    cursor = until;
  }
  function range(from: number, to: number) {
    const start = Math.max(cursor, Math.min(games.length, from));
    space(start);
    for (; cursor < Math.min(games.length, to); cursor++) {
      const game = games[cursor]!;
      children.push(
        <Card
          key={'card-' + game.id}
          current={cursor === index}
          index={cursor}
          game={game}
          behavior={behavior}
          favorite={favorites.has(game.id)}
        />,
      );
    }
  }
  if (!large) range(0, games.length);
  else {
    range(0, 1);
    const ranges = [
      [index - 4, index + 5],
      [windowStart - 8, windowStart + count + 8],
    ] as [number, number][];
    for (const [a, b] of ranges.sort((x, y) => x[0] - y[0])) range(a, b);
    range(games.length - 1, games.length);
  }
  return (
    <div id="games" data-windowed={large || undefined} ref={ref} hidden={!games.length}>
      {children}
    </div>
  );
}

export function Spotlight({
  game,
  items,
  behavior,
}: {
  game: Game;
  items: { icon: IconName; text: string }[];
  behavior: Behavior;
}) {
  const [failed, setFailed] = useState(false);
  const [name, edition] = game.title.split(' – ', 2);
  return (
    <>
      <h1
        className={game.installed && game.playable ? undefined : 'archive-title'}
        aria-label={game.title}
      >
        {game.logo && !failed ? (
          <img
            src={behavior.art(game, 'logo')}
            alt={game.title}
            onLoad={(e) => behavior.checkLogoContrast(e.currentTarget)}
            onError={() => setFailed(true)}
          />
        ) : (
          <>
            {name}
            {edition && <small>{edition}</small>}
          </>
        )}
      </h1>
      <p>
        {items.map(({ icon, text }) => (
          <span key={icon}>
            <Icon name={icon} />
            {text}
          </span>
        ))}
      </p>
    </>
  );
}
