import type { Game } from './types';
const { language, t } = window.HollyLocale;

// Keep provider identifiers and the private launcher title stable across languages.
export function localizeGame(row: Game): Game {
  const copy = row.translations?.[language];
  const art = row.artwork?.[language] || {};
  const fallback = row.artwork?.en || {};
  const game: Game = {
    ...row,
    launchTitle: row.title,
    title: copy?.title || row.title,
    summary: copy?.summary || row.summary,
    summaryLanguage: copy?.summary ? language : 'en',
    genres: Array.isArray(row.genres)
      ? row.genres
          .filter((value) => typeof value === 'string')
          .map((value) => t(value === 'Platform' ? 'Platformer' : value))
      : undefined,
  };
  for (const kind of ['hero', 'cover', 'logo'] as const) {
    const file = art[kind] || fallback[kind];
    if (
      file &&
      /^[0-9]+-(en|fr)-(hero|cover|logo)\.(jpg|png)$/.test(file) &&
      file.startsWith(row.id + '-')
    )
      game[kind] = file;
  }
  if (copy?.originalCover && !art.cover && row.originalCover) game.cover = row.originalCover;
  // Prefer a text-free banner and live type over an edition label baked into a foreign cover.
  if (copy?.caption && !art.cover && game.hero) {
    game.cover = game.hero;
    game.coverCaption = copy.caption;
  }
  if (copy?.textLogo && !art.logo) game.logo = null;
  return game;
}
