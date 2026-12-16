import { AccountPage, currentPage } from './features/account/AccountPage';
import { Avatar } from './features/account/Avatar';
import { Icon } from './Icon';
import { flushSync } from 'react-dom';
import { useState, useRef, useEffect, useLayoutEffect, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import type { Account, Game } from './types';
import { createDeck } from './deck.js';
import { direct, request } from './session';
import { playable, padHint } from './game';
import { localizeGame } from './catalog-locale';
import { SignIn, LocalSignIn } from './features/auth/SignIn';
import { Shelf, Spotlight, type Behavior } from './features/library/Shelf';
import { art, checkLogoContrast, metadata, unavailable } from './features/library/art';
import { dialogs, command } from './features/library/dialogs';
import { bindNavigation } from './features/library/navigation';
import { status } from './features/library/status';
const { t, language, locale } = window.HollyLocale;
const tabs = { all: t('Library'), recent: t('Recent'), favorites: t('Favorites') };
type Tab = keyof typeof tabs;
const tabIcons = { all: 'grid', recent: 'clock', favorites: 'heart' } as const;
const headings = { all: t('All games'), recent: t('Recently played'), favorites: t('My favorites') };
const empty = {
  all: direct
    ? 'No apps yet. Run python3 hollyplay.py pair on the server, then refresh.'
    : t('The library is empty.'),
  recent: t('Games you launch here will appear in this section.'),
  favorites: t('Select the heart on a game to add it here.'),
};
function Hints({ pad, selected }: { pad?: string; selected?: Game }) {
  const sony = /sony|dualsense|wireless controller|054c/i.test(pad ?? '');
  const entries = pad
    ? [
        [sony ? '✕' : 'A', t('Select')],
        [sony ? '◯' : 'B', t('Back')],
        [sony ? '□' : 'X', t('Favorite')],
        [sony ? '△' : 'Y', t('Find')],
        [sony ? 'L1 / R1' : 'LB / RB', 'Collections'],
      ]
    : [
        ['← →', t('Browse')],
        ...(playable(selected) ? [[t('Enter'), t('Play')]] : []),
        ['F', t('Favorite')],
        ['/', t('Find')],
      ];

  return (
    <div id="hints">
      {entries.map(([key = '', label]) => (
        <span
          key={key}
          ref={(node) => {
            if (node) {
              const hint = padHint(key);
              if (pad && key.length === 1 && !hint.className) hint.className = 'pad-key';
              node.replaceChildren(hint, label ?? '');
            }
          }}
        />
      ))}
    </div>
  );
}
function Backdrop({ game }: { game?: Game }) {
  const src =
    game && (game.hero || game.cover)
      ? art(game, game.hero ? 'hero' : 'cover')
      : direct
        ? ''
        : '/welcome.jpg';
  const [shown, show] = useState<string>();
  useEffect(() => {
    if (!src) return;
    const img = new Image();
    img.onload = () => show(src);
    img.src = src;
    return () => {
      img.onload = null;
    };
  }, [src]);
  return (
    <div id="backdrop" aria-hidden="true" className={game && !playable(game) ? 'archive' : ''}>
      {shown && <img alt="" key={shown} src={shown} />}
    </div>
  );
}
function preferences(key: string): { favorites?: string[]; recent?: string[] } {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    const list = (items: unknown) =>
      Array.isArray(items) ? items.filter((id): id is string => typeof id === 'string') : [];
    return {
      favorites: list('favorites' in data ? data.favorites : null),
      recent: list('recent' in data ? data.recent : null),
    };
  } catch {
    return {};
  }
}
function Portal({ account, catalog }: { account: Account | null; catalog: Game[] }) {
  const signed = account?.status === 'active';
  const [page, setPage] = useState(() => (signed ? currentPage(account?.admin) : null));
  useEffect(() => {
    if (!signed) return;
    const route = () => setPage(currentPage(account?.admin));
    window.addEventListener('hashchange', route);
    return () => window.removeEventListener('hashchange', route);
  }, [signed, account]);
  useEffect(() => {
    document.title = page
      ? 'HollyPlay · ' + (page === 'admin' ? 'Administration' : t('My account'))
      : t('HollyPlay · Library');
  }, [page]);
  function show(next: ReturnType<typeof currentPage>) {
    const url = new URL(location.href);
    url.searchParams.delete('admin');
    url.hash = next ?? '';
    if (!page && next) history.pushState(null, '', url);
    else history.replaceState(null, '', url);
    setPage(next);
    if (!next) requestAnimationFrame(() => document.querySelector<HTMLElement>('#account')?.focus());
  }
  const key = 'hollyplay.library.' + String(account?.id);
  const [profile, save] = useState(() => preferences(key));
  const [tab, setTab] = useState<Tab>('all'),
    [id, pick] = useState<string>(),
    [pad, setPad] = useState<string>();
  const [connection, update] = useState<Awaited<ReturnType<typeof status>>>({
    label: t('Connecting to PC…'),
    online: false,
    game: null,
  });
  const activity = account?.admin ? connection.activity : undefined;
  const refreshLibrary = useRef<() => void>(undefined);
  useEffect(() => {
    if (!page) refreshLibrary.current?.();
  }, [page]);
  const favorites = useMemo(() => new Set(profile.favorites), [profile]);
  const visible = useMemo(
    () =>
      tab === 'all'
        ? catalog
        : tab === 'recent'
          ? catalog.filter((g) => g.lastPlayed || profile.recent?.includes(g.id)).slice(0, 30)
          : catalog.filter((g) => favorites.has(g.id)),
    [tab, catalog, profile, favorites],
  );
  const selected = visible.find((g) => g.id === id) ?? visible[0],
    index = selected ? visible.indexOf(selected) : -1;
  const favorite = !!selected && favorites.has(selected.id);
  const panel = useRef<HTMLDialogElement>(null),
    modal = useRef<ReturnType<typeof dialogs> | null>(null);
  const deck = useRef<ReturnType<typeof createDeck> | null>(null),
    running = useRef<Game | null>(null);
  useLayoutEffect(() => {
    running.current = connection.game;
  }, [connection]);
  useEffect(() => {
    const settings = (deck.current = createDeck(null, () => running.current));
    bindNavigation(settings, setPad);
    if (!account || !signed) return;
    let disposed = false,
      pending = false,
      queued = false;
    let timer: number | undefined;
    function refresh() {
      if (disposed || document.hidden || document.getElementById('account-page')) return;
      if (pending) {
        queued = true;
        return;
      }
      clearTimeout(timer);
      pending = true;
      void status(catalog)
        .then((result) => {
          if (!disposed) update(result);
        })
        .finally(() => {
          pending = false;
          if (disposed) return;
          timer = window.setTimeout(refresh, queued ? 0 : account?.admin ? 5000 : 15000);
          queued = false;
        });
    }
    const ui = (modal.current = dialogs(panel.current!, account, catalog, refresh));
    refreshLibrary.current = refresh;
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      disposed = true;
      clearTimeout(timer);
      refreshLibrary.current = undefined;
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      ui.dispose();
    };
  }, [account, signed, catalog]);
  const behavior = useMemo<Behavior>(
    () => ({
      art,
      checkLogoContrast,
      unavailable,
      select: (g) => flushSync(() => pick(g.id)),
      launch: (g) => modal.current?.launch(g),
    }),
    [],
  );
  function change(tab: Tab, target?: string) {
    setTab(tab);
    pick(target ?? selected?.id);
  }
  useLayoutEffect(() => {
    if (page) return;
    const current = document.querySelector<HTMLElement>('#games [aria-current]');
    if (!current && signed) document.querySelector<HTMLElement>('[data-tab=' + tab + ']')?.focus();
    else if (
      current &&
      (document.body.classList.contains('pad') || current === document.activeElement || id === undefined)
    )
      current.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      });
  }, [selected, tab, id, signed, page]);
  function toggleFavorite() {
    if (!selected) return;
    const list = profile.favorites ?? [],
      next = {
        ...profile,
        favorites: favorite ? list.filter((i) => i !== selected.id) : [selected.id, ...list],
      };
    save(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {}
  }
  function step(delta: number) {
    const current = document.querySelector('#games [aria-current]');
    const target = delta > 0 ? current?.nextElementSibling : current?.previousElementSibling;
    if (target instanceof HTMLButtonElement) target.focus({ preventScroll: true });
  }
  const star = favorite ? t('Remove from favorites') : t('Add to favorites');
  return (
    <>
      <Backdrop game={selected} />
      <header hidden={!!page}>
        <div className="hp-brand">HollyPlay</div>
        <nav id="tabs" aria-label={t('Collections')} hidden={!signed}>
          {(Object.keys(tabs) as Tab[]).map((name) => (
            <button key={name} data-tab={name} aria-pressed={tab === name} onClick={() => change(name)}>
              <Icon name={tabIcons[name]} />
              {tabs[name]}
            </button>
          ))}
        </nav>
        <div id="tools" hidden={!signed}>
          <button
            id="search"
            title={t('Search')}
            aria-label={t('Search')}
            onClick={() =>
              modal.current?.search((id) => {
                flushSync(() => change('all', id));
                document.querySelector<HTMLElement>('#games [aria-current]')?.focus();
              })
            }
          >
            <Icon name="search" />
          </button>
          <button
            id="native"
            hidden={!account?.admin}
            title={t('Play with Moonlight')}
            aria-label={t('Play with Moonlight')}
            onClick={() => modal.current?.launch(null)}
          >
            <Icon name="moon" />
          </button>
          <button
            id="settings"
            title={t('Settings')}
            aria-label={t('Settings')}
            onClick={() => deck.current?.toggle()}
          >
            <Icon name="tune" />
          </button>
          <button
            id="account"
            title={[
              account?.name,
              account?.admin ? t('Administration and account') : t('Account and session'),
            ]
              .filter(Boolean)
              .join(' · ')}
            aria-label={[
              account?.name && account.name !== account.email ? account.name : '',
              t('Account and session'),
            ]
              .filter(Boolean)
              .join(' · ')}
            onClick={() => show('account')}
          >
            {account && <Avatar person={account} />}
            {account?.name && account.name !== account.email && (
              <span className="profile-header-name" dir="auto">
                {account.name}
              </span>
            )}
          </button>
        </div>
      </header>
      {page && account && signed && (
        <AccountPage
          account={account}
          page={page}
          show={show}
          catalog={catalog}
          favorites={catalog.filter((g) => favorites.has(g.id)).length}
          pad={pad}
          settings={() => deck.current?.toggle()}
          modal={() => modal.current!}
          library={(target) => {
            show(null);
            change(target);
            requestAnimationFrame(() =>
              document.querySelector<HTMLElement>('#games [aria-current]')?.focus(),
            );
          }}
        />
      )}
      <main id="library" hidden={!signed || !!page}>
        <section
          id="spotlight"
          style={{ visibility: selected ? 'visible' : 'hidden' }}
          aria-label={t('Selected game')}
        >
          <div id="details" aria-live="polite" key={selected?.id}>
            {selected && (
              <Spotlight
                game={selected}
                items={metadata(selected, !!account?.admin)}
                behavior={behavior}
              />
            )}
          </div>
          <div className="actions">
            <button
              id="play"
              className="primary"
              disabled={!playable(selected)}
              onClick={() => selected && behavior.launch(selected)}
            >
              <Icon name={playable(selected) ? 'play' : 'lock'} />
              {selected && !playable(selected)
                ? unavailable(selected)
                : connection.game?.id === selected?.id
                  ? t('Resume')
                  : t('Play')}
            </button>
            <button
              id="favorite"
              className="round"
              title={star}
              aria-label={star}
              aria-pressed={favorite}
              onClick={toggleFavorite}
            >
              <Icon name="heart" />
            </button>
            <button
              id="game-info"
              className="round"
              aria-label={t('Game details')}
              title={t('Game details · I')}
              onClick={() => selected && modal.current?.details(selected)}
            >
              <Icon name="info" />
            </button>
            <button
              id="quit-game"
              hidden={!connection.game}
              title={connection.game ? t('Quit {title}', { title: connection.game.title }) : ''}
              onClick={() => modal.current?.confirmQuit(connection.game)}
            >
              <Icon name="exit" />
              {t('Quit game')}
            </button>
          </div>
        </section>
        <section id="shelf" aria-labelledby="heading">
          <div className="section-title">
            <h2 id="heading">
              <Icon name={tabIcons[tab]} />
              {headings[tab]}
            </h2>
            <span id="count">{visible.length}</span>
            <div id="arrows" hidden={!selected}>
              <button
                className="round"
                id="prev"
                aria-label={t('Previous game')}
                disabled={index <= 0}
                onClick={() => step(-1)}
              >
                <Icon name="left" />
              </button>
              <button
                className="round"
                id="next"
                aria-label={t('Next game')}
                disabled={index >= visible.length - 1}
                onClick={() => step(1)}
              >
                <Icon name="right" />
              </button>
            </div>
          </div>
          <Shelf games={visible} index={index} behavior={behavior} favorites={favorites} />
          <p id="empty" hidden={!!selected}>
            <Icon name={tabIcons[tab]} />
            {empty[tab]}
          </p>
        </section>
        <footer>
          {activity ? (
            <button
              id="session-link"
              data-live={!!(activity.live || activity.clients)}
              onClick={() => show('admin')}
              title={t('Current session')}
            >
              {activity.live && activity.player ? (
                <Avatar person={{ name: activity.player, picture: activity.picture }} />
              ) : (
                <Icon name={activity.clients ? 'moon' : 'clock'} />
              )}
              <span>
                <strong>{activity.clients && !activity.live ? t('Live') : connection.label}</strong>
                {activity.live && activity.player && <bdi> · {activity.player}</bdi>}
                {!activity.live && !!activity.clients && ' · Moonlight'}
              </span>
              <Icon name="right" />
            </button>
          ) : (
            <span id="connection" data-state={connection.online ? 'online' : 'offline'}>
              <Icon name={connection.online ? 'wifi' : 'moon'} />
              <span>{connection.label}</span>
            </span>
          )}
          <Hints pad={pad} selected={selected} />
        </footer>
      </main>
      <section id="welcome" hidden={signed}>
        {direct ? (
          !signed && <LocalSignIn />
        ) : (
          <form id="login" onSubmit={(e) => e.preventDefault()}>
            {!signed && <SignIn account={account} language={language} t={t} command={command} />}
          </form>
        )}
      </section>
      <dialog id="panel" ref={panel} aria-labelledby="panel-title">
        <div className="hp-brand">HollyPlay</div>
        <div className="panel-top">
          <h2 id="panel-title" />
          <button className="round" id="close" aria-label={t('Close')}>
            <Icon name="close" />
          </button>
        </div>
        <div id="options" />
        <p id="status" role="status" />
        <div id="keyboard" hidden />
      </dialog>
    </>
  );
}
const root = createRoot(document.getElementById('portal')!);
async function boot() {
  const r = await fetch('/api/user', { cache: 'no-store', signal: AbortSignal.timeout(9000) });
  if (!r.ok && r.status !== 401)
    throw Object.assign(new Error('Account unavailable'), { status: r.status });
  const account = r.ok ? ((await r.json()) as Account) : null;
  // The direct host has no separate Windows session or user administration.
  if (direct && account) {
    account.admin = false;
    account.email = '';
  }
  const catalog =
    account?.status === 'active'
      ? ((await (await request('library.json')).json()) as Game[]).map(localizeGame)
      : [];
  catalog.sort(
    (a, b) =>
      Number(b.installed) - Number(a.installed) ||
      (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0) ||
      (a.catalogRank ?? Number.MAX_SAFE_INTEGER) - (b.catalogRank ?? Number.MAX_SAFE_INTEGER) ||
      a.title.localeCompare(b.title, locale, { numeric: true }),
  );
  root.render(<Portal account={account} catalog={catalog} />);
}
void boot().catch((error: unknown) =>
  root.render(
    <section id="welcome">
      <div id="login">
        <Icon name="alert" />
        <h1>
          {(error as { status?: number })?.status === 403
            ? t('Access denied.')
            : t('Library unavailable')}
        </h1>
        <button onClick={() => location.reload()}>{t('Try again')}</button>
      </div>
    </section>,
  ),
);
