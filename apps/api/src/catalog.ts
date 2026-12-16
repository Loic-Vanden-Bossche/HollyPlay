import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { LibraryItem } from '@hollyplay/contracts';

type Kind = 'cover' | 'hero' | 'logo';
export type Game = LibraryItem & Partial<Record<Kind, string>> & { keepArtwork?: boolean };
interface Entry {
  title: string;
  igdb?: Record<string, unknown>;
  steamgrid?: {
    images?: Partial<Record<Kind, string>>;
    artists?: Partial<Record<Kind, string>>;
    steamGridId?: number;
  };
}
// Only optional display fields cross the metadata boundary.
function decorate(data: Record<string, unknown> | undefined) {
  const details: Record<string, unknown> = {};
  if (!data) return details;
  for (const key of ['igdbId', 'year', 'rating']) {
    const value = data[key];
    if (typeof value === 'number' && Number.isFinite(value)) details[key] = value;
  }
  for (const key of ['developer', 'summary']) {
    const value = data[key];
    if (typeof value === 'string') details[key] = value.slice(0, 1800);
  }
  if (Array.isArray(data.genres))
    details.genres = data.genres.filter((item): item is string => typeof item === 'string').slice(0, 4);
  return details;
}

async function load(games: Game[], dir: string) {
  const snapshot = JSON.parse(await readFile(join(dir, 'metadata.json'), 'utf8')) as Record<
    string,
    Entry
  >;
  if (!snapshot || Array.isArray(snapshot) || typeof snapshot !== 'object')
    throw new Error('Invalid metadata');
  async function resolve(game: Game) {
    const entry = snapshot?.[game.id];
    if (!entry || entry.title !== game.title || !/^[a-z0-9]+$/.test(game.id)) return game;
    const details = decorate(entry.igdb);
    const grid = entry.steamgrid,
      artists: Partial<Record<Kind, string>> = {};
    for (const kind of ['cover', 'hero', 'logo'] as const) {
      const file = grid?.images?.[kind];
      if (
        typeof file !== 'string' ||
        (game.keepArtwork && game[kind]) ||
        !new RegExp('^sg-' + kind + '-[a-f0-9]{20}[.](jpg|png)$').test(file) ||
        !(await stat(join(dir, game.id, file)).then(
          (s) => s.isFile(),
          () => false,
        ))
      )
        continue;
      details[kind] = file;
      if (typeof grid?.steamGridId === 'number') details.steamGridId = grid.steamGridId;
      const artist = grid?.artists?.[kind];
      if (typeof artist === 'string') artists[kind] = artist;
    }
    return { ...game, ...details, artists };
  }
  const output: Game[] = [];
  for (let i = 0; i < games.length; i += 16) {
    output.push(...(await Promise.all(games.slice(i, i + 16).map(resolve))));
  }
  return output;
}

// The worker publishes by atomic rename. Share a single refresh between requests,
// never cache a viewer's playback order or access rights.
export function catalogReader(games: Game[], dir = '/images') {
  let revision: string | undefined,
    snapshot = games,
    expires = 0,
    pending: Promise<Game[]> | undefined;
  async function refresh() {
    const file = await stat(join(dir, 'metadata.json'), { bigint: true });
    const key = [file.ino, file.mtimeNs, file.size].join('/');
    if (key !== revision || Date.now() >= expires) {
      const rows = await load(games, dir);
      snapshot = rows;
      revision = key;
      expires = Date.now() + 60000;
    }
    return snapshot;
  }
  return () =>
    (pending ??= refresh()
      .catch(() => snapshot)
      .finally(() => {
        pending = undefined;
      }));
}
export function catalog(games: Game[], dir = '/images') {
  return catalogReader(games, dir)();
}

// Share the ordering, never another account's timestamps or play counts.
// Equal dates keep the same rank for locale-aware title sorting in the client.
export function catalogRanks(games: Game[], history: { game: string; at: number }[]) {
  const owner = new Map(history.map(({ game, at }) => [game, at]));
  const dates = games.map((g) => Math.max(g.lastPlayed || 0, owner.get(g.id) ?? 0));
  const order = new Map([...new Set(dates)].sort((a, b) => b - a).map((date, index) => [date, index]));
  return new Map(games.map((game, index) => [game.id, order.get(dates[index]!)]));
}
