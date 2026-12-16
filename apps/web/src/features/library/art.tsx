import { Icon, type IconName } from '../../Icon';
import { playable } from '../../game';
import type { Game, Artwork } from '../../types';
const { t } = window.HollyLocale;
export const genres = new Map([
  ['larpcity', t('Action · Open world')],
  ['553850', t('Action · Co-op')],
  ['2592160', t('Adventure · Story-driven')],
  ['1085660', t('FPS · Sci-fi')],
  ['489830', t('RPG · Open world')],
  ['284160', t('Driving · Simulation')],
  ['730', t('FPS · Competitive')],
  ['3241660', t('Horror · Co-op')],
  ['ea16050355', t('Adventure · Co-op')],
  ['1478500', t('Adventure · Co-op')],
  ['220200', t('Space · Simulation')],
  ['4356080', t('Action · Co-op')],
  ['4262460', 'Action'],
]);
export function art(game: Game, type: Artwork) {
  return '/api/art/' + game.id + '/' + (game[type] ?? '');
}
export const platform = (game: Game) =>
  game.id === 'larpcity'
    ? 'LarpCity'
    : /^ea\d+$/.test(game.id)
      ? 'EA app'
      : /^\d+$/.test(game.id)
        ? 'Steam'
        : t('Custom game');
// Some community wordmarks use dark ink on a transparent background.
export function checkLogoContrast(image: HTMLImageElement) {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return;
  context.drawImage(image, 0, 0, 64, 32);
  const pixels = context.getImageData(0, 0, 64, 32).data;
  let visible = 0,
    dark = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3]! < 80) continue;
    visible++;
    if (Math.max(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) < 105) dark++;
  }
  if (visible < 64 * 32 * 0.8 && dark > visible * 0.8) image.classList.add('light-ink');
}

export const unavailable = (game: Game) => (game.installed ? t('Unavailable') : t('Not installed'));
export function metadata(game: Game, admin: boolean) {
  const { locale } = window.HollyLocale;

  const items: { icon: IconName; text: string }[] = [{ icon: 'pad', text: platform(game) }];
  if (game.year) items.push({ icon: 'calendar', text: String(game.year) });
  if (game.saveMode === 'shared') items.push({ icon: 'people', text: t('Shared progress') });
  if (game.saveMode === 'profile') items.push({ icon: 'save', text: t('Personal local data') });
  if (!admin && game.installed && !game.playable) items.push({ icon: 'shield', text: t('Owner only') });
  const tags = genres.get(game.id) || game.genres?.slice(0, 2).join(' · ');
  if (playable(game)) {
    if (tags) items.push({ icon: 'tag', text: tags });
  } else {
    items.push({
      icon: 'clock',
      text: game.lastPlayed
        ? t('Last played on {date}', {
            date: new Date(game.lastPlayed * 1000).toLocaleDateString(locale),
          })
        : t('No play history'),
    });
  }
  return items;
}
export function Details({ game }: { game: Game }) {
  const { locale } = window.HollyLocale;
  const fields = [
    ['pad', t('Platform'), platform(game)],
    [
      playable(game) ? 'check' : 'lock',
      t('Availability'),
      playable(game) ? t('Ready to play') : unavailable(game),
    ],
    ['people', t('Developer'), game.developer],
    ['calendar', t('Release year'), game.year],
    ['tag', 'Genres', genres.get(game.id) || game.genres?.join(' · ')],
    ['star', t('IGDB rating'), game.rating && game.rating + ' / 100'],
    [
      'clock',
      t('Last played'),
      game.lastPlayed
        ? new Date(game.lastPlayed * 1000).toLocaleDateString(locale, { dateStyle: 'long' })
        : t('No play history'),
    ],
  ] as const;
  const credits = [];
  if (/^\d+$/.test(game.id)) credits.push('Steam');
  if (game.igdbId) credits.push('IGDB.com');
  if (game.steamGridId && ['hero', 'cover', 'logo'].some((k) => game[k as Artwork]?.startsWith('sg-'))) {
    credits.push('SteamGridDB', ...new Set(Object.values(game.artists || {})));
  }

  return (
    <>
      {(game.hero || game.cover) && (
        <img
          alt=""
          src={art(game, game.hero ? 'hero' : 'cover')}
          onError={(e) => (e.currentTarget.hidden = true)}
        />
      )}
      <dl>
        {fields.map(([icon, label, value]) =>
          value ? (
            <div key={label}>
              <dt>
                <Icon name={icon} />
                {label}
              </dt>
              <dd>{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
      {game.summary && <p lang={game.summaryLanguage}>{game.summary}</p>}
      {!!credits.length && <small>{credits.join(' · ')}</small>}
    </>
  );
}
