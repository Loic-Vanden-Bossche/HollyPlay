import { Alerts, Install } from './Notifications';
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { Icon, type IconName } from '../../Icon';
import { direct, request, sessionEnabled } from '../../session';
import type { Account, Game, Person, Seat } from '../../types';
import { command, type dialogs } from '../library/dialogs';
import { Avatar } from './Avatar';
import { SessionSummary } from './SessionSummary';
import { activityOf, canEndSession } from './activity';
import { padHint } from '../../game';

const { t, locale } = window.HollyLocale;
type Dialogs = ReturnType<typeof dialogs>;
type Page = 'account' | 'admin';
export function currentPage(admin?: boolean): Page | null {
  if (
    admin &&
    (location.hash === '#admin' || (!location.hash && new URLSearchParams(location.search).has('admin')))
  )
    return 'admin';
  return location.hash === '#account' ? 'account' : null;
}
type Props = {
  account: Account;
  page: Page;
  catalog: Game[];
  favorites: number;
  pad?: string;
  show: (page: Page | null) => void;
  library: (tab: 'recent' | 'favorites') => void;
  settings: () => void;
  modal: () => Dialogs;
};
function Action({
  name,
  children,
  run,
  disabled,
  detail,
}: {
  name: IconName;
  children: ReactNode;
  run: () => void;
  disabled?: boolean;
  detail?: string;
}) {
  return (
    <button className="profile-action" disabled={disabled} onClick={run}>
      <Icon name={name} />
      <span>
        {children}
        {detail && <small>{detail}</small>}
      </span>
      <Icon name="right" />
    </button>
  );
}
const labels = { pending: t('Pending'), active: t('Approved'), blocked: t('Access blocked') };
const badges = { pending: 'clock', active: 'check', blocked: 'block' } as const;
function People({
  people,
  playing,
  modify,
}: {
  people: Person[];
  playing?: number;
  modify: (person: Person, next: 'active' | 'blocked') => void;
}) {
  const [filter, select] = useState<'all' | Person['status']>('all');
  const list = people.filter((p) => filter === 'all' || filter === p.status);
  return (
    <section className="profile-card profile-users">
      <h2>
        <Icon name="people" />
        {t('Players')} <small>{people.length}</small>
      </h2>
      <div className="profile-filters">
        {(['all', 'pending', 'active', 'blocked'] as const).map((f) => (
          <button key={f} onClick={() => select(f)} aria-pressed={filter === f}>
            {f === 'all' ? t('All') : f === 'blocked' ? t('Blocked') : labels[f]}
          </button>
        ))}
      </div>
      {!list.length && <p className="profile-caption">{t('No accounts in this view.')}</p>}
      {list.map((person) => (
        <article key={person.id} className="profile-member">
          <Avatar person={person} />
          <div className="profile-person">
            <strong dir="auto">{person.name || person.email}</strong>
            {person.name && person.name !== person.email && <span>{person.email}</span>}
            <small data-status={person.status}>
              <Icon name={badges[person.status]} />
              {labels[person.status]}
              {person.id === playing && <span className="session-indicator">· {t('In game')}</span>}
            </small>
          </div>
          <div className="profile-actions">
            {person.status !== 'active' && (
              <button onClick={() => modify(person, 'active')}>
                <Icon name="check" />
                {t('Approve')}
              </button>
            )}
            {person.status !== 'blocked' && (
              <button onClick={() => modify(person, 'blocked')}>
                <Icon name="block" />
                {t('Block')}
              </button>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}

function AccountHints({ pad, admin }: { pad?: string; admin: boolean }) {
  const sony = /sony|dualsense|wireless controller|054c/i.test(pad ?? '');
  const hints = [
    [pad ? (sony ? '✕' : 'A') : t('Enter'), t('Select')],
    [pad ? (sony ? '◯' : 'B') : t('Esc'), t('Back')],
  ];
  if (pad && admin) hints.push([sony ? 'L1 / R1' : 'LB / RB', t('Tabs')]);
  return (
    <div className="profile-hints">
      {hints.map(([key = '', label]) => (
        <span
          key={key}
          ref={(node) => {
            node?.replaceChildren(padHint(key), label ?? '');
          }}
        />
      ))}
    </div>
  );
}

export function AccountPage({
  account,
  page,
  show,
  catalog,
  favorites,
  settings,
  library,
  modal,
  pad,
}: Props) {
  const admin = page === 'admin' && account.admin;
  const [people, setPeople] = useState<Person[]>([]);
  const [seat, setSeat] = useState<Seat>();
  const [others, setOthers] = useState<number>();
  const [message, setMessage] = useState('');
  const [refresh, update] = useState(0);
  const reload = () => update((x) => x + 1);
  useLayoutEffect(() => {
    document
      .querySelector<HTMLElement>('#account-page [aria-current="page"]')
      ?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [page]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function get<T>(url: string) {
      return (await request(url, { signal })).json() as Promise<T>;
    }
    let pending = false;
    let nextListRefresh = 0;
    const load = async () => {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const [session, data] = await Promise.all([
          get<Seat>('seat'),
          admin
            ? Date.now() >= nextListRefresh
              ? get<Person[]>('admin/users')
              : null
            : get<{ others: number }>('account/sessions'),
        ]);
        if (signal.aborted) return;
        setSeat(session);
        if (Array.isArray(data)) {
          setPeople(data);
          nextListRefresh = Date.now() + 15000;
        } else if (data) setOthers(data.others);
        setMessage('');
      } catch (error) {
        if (!signal.aborted) {
          setSeat(undefined);
          setMessage(error instanceof Error ? error.message : t('Connection interrupted.'));
        }
      } finally {
        pending = false;
      }
    };
    const refreshData = () => void load();
    refreshData();
    const timer = setInterval(refreshData, 5000);
    window.addEventListener('focus', refreshData);
    document.addEventListener('visibilitychange', refreshData);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('focus', refreshData);
      document.removeEventListener('visibilitychange', refreshData);
    };
  }, [admin, refresh]);
  const modify = (person: Person, next: 'active' | 'blocked') => {
    const approve = next === 'active';
    modal().confirmAction(
      approve ? t('Approve access?') : t('Block access?'),
      person.email,
      approve ? t('Approve') : t('Block'),
      approve ? 'check' : 'block',
      async () => {
        await command('admin/users', { id: person.id, status: next });
        reload();
        requestAnimationFrame(() =>
          document.querySelector<HTMLElement>('.profile-filters [aria-pressed=true]')?.focus(),
        );
      },
    );
  };
  const logout = () =>
    modal().confirmAction(
      t('Sign out?'),
      account.email || account.name,
      t('Sign out'),
      'exit',
      async () => {
        await command('logout');
        location.replace('/');
      },
    );
  const revoke = () =>
    modal().confirmAction(
      t('Sign out elsewhere?'),
      t('Only this browser will stay signed in. Other web streams on your account will disconnect.'),
      t('Sign out other browsers'),
      'exit',
      async () => {
        await command('account/sessions');
        reload();
      },
    );
  const activity = activityOf(seat);
  const canWatch = seat && activity === 'web' && !seat.mine && seat.appId != null && seat.hostId != null;
  const endAction =
    sessionEnabled && seat && canEndSession(seat) && (admin || seat.mine || seat.canEnd) ? (
      <Action name="power" run={() => modal().endSession(seat, reload)}>
        {seat.state === 'stopped' && seat.launching ? t('Cancel launch') : t('End gaming session')}
      </Action>
    ) : null;
  const played = catalog.filter((g) => g.lastPlayed).length;
  return (
    <main id="account-page">
      <div className="profile-bar">
        <button id="account-back" onClick={() => show(admin ? 'account' : null)}>
          <Icon name="back" />
          {admin ? t('My account') : t('Library')}
        </button>
        <div className="hp-brand">HollyPlay</div>
        <button onClick={reload} className="round" title={t('Refresh')} aria-label={t('Refresh')}>
          <Icon name="reset" />
        </button>
      </div>
      <div className="profile-nav">
        <button
          data-view="account"
          aria-pressed={!admin}
          aria-current={!admin ? 'page' : undefined}
          onClick={() => show('account')}
        >
          <Icon name="account" />
          {t('My account')}
        </button>
        {account.admin && (
          <button
            data-view="admin"
            aria-pressed={admin}
            aria-current={admin ? 'page' : undefined}
            onClick={() => show('admin')}
          >
            <Icon name="shield" />
            Administration
          </button>
        )}
      </div>
      {message && (
        <p className="profile-error" role="alert">
          {message}
        </p>
      )}
      <div className="profile-columns" key={page}>
        {admin ? (
          <>
            <section className="profile-card profile-host">
              <h1>
                <Icon name="screen" />
                {t('Gaming PC')}
              </h1>
              <SessionSummary seat={seat} catalog={catalog} />
              {canWatch && (
                <Action
                  name="eye"
                  run={() =>
                    location.assign(
                      '/stream.html?' +
                        new URLSearchParams({
                          hostId: String(seat.hostId),
                          appId: String(seat.appId),
                          observe: '1',
                        }).toString(),
                    )
                  }
                >
                  {t('Watch only')}
                </Action>
              )}
              {seat && ['idle', 'free', 'offline', 'reserved'].includes(activity) && (
                <>
                  <Action
                    name="screen"
                    run={() => void modal().launch(null, undefined, false, true, reload)}
                  >
                    {t('Windows gaming desktop')}
                  </Action>
                  <Action name="link" run={() => location.assign('/admin-pair.html')}>
                    {t('Pair a Moonlight device')}
                  </Action>
                </>
              )}
              {endAction}
              <Alerts refresh={refresh} />
            </section>
            <People
              people={people}
              playing={activity === 'web' ? seat?.playerId : undefined}
              modify={modify}
            />
          </>
        ) : (
          <>
            <section className="profile-card profile-id">
              <div className="profile-cover" />
              <Avatar person={account} />
              <div className="profile-bio">
                <h1 dir="auto">{account.name}</h1>
                {account.email && account.email !== account.name && <p>{account.email}</p>}
                <div className="profile-badges">
                  <span>
                    <Icon name={account.admin ? 'shield' : 'pad'} />
                    {direct ? 'Owner' : account.admin ? t('Administrator') : t('Player')}
                  </span>
                  <span>
                    <Icon name="check" />
                    {direct ? 'Local account' : 'Google'}
                  </span>
                </div>
                {account.created && (
                  <p className="profile-caption">
                    {t('Member since {date}', {
                      date: new Date(account.created * 1000).toLocaleDateString(locale, {
                        dateStyle: 'long',
                      }),
                    })}
                  </p>
                )}
              </div>
              <div className="profile-stats">
                <button onClick={() => library('recent')}>
                  <Icon name="clock" />
                  <strong>{played}</strong>
                  <span>{t('Games played')}</span>
                </button>
                <button onClick={() => library('favorites')}>
                  <Icon name="heart" />
                  <strong>{favorites}</strong>
                  <span>{t('Favorites')}</span>
                </button>
              </div>
            </section>
            <section className="profile-card profile-manage">
              <h2>
                <Icon name="tune" />
                {t('Preferences')}
              </h2>
              <Action name="pad" run={settings}>
                {t('Streaming and controls')}
              </Action>
              <Install />
              <h2>
                <Icon name="shield" />
                {t('Sessions and security')}
              </h2>
              <Action
                name="screen"
                disabled={!others}
                run={revoke}
                detail={
                  others === undefined
                    ? t('Checking sessions…')
                    : others === 0
                      ? t('Only this browser is signed in.')
                      : t('Other active sessions: {count}', { count: others })
                }
              >
                {t('Sign out other browsers')}
              </Action>
              {endAction && <SessionSummary seat={seat} catalog={catalog} />}
              {endAction}
              <Action name="exit" run={logout}>
                {t('Sign out')}
              </Action>
              <p className="profile-caption">
                {direct
                  ? 'Change your password on the server with python3 hollyplay.py password.'
                  : account.name === account.email
                    ? t('Sign out and back in with Google to load your name and photo.')
                    : t('Your Google name and photo refresh when you sign in.')}
              </p>
              {direct && (
                <p className="profile-caption">
                  <a href="/notice.txt">Source and credits</a> ·{' '}
                  <a href="/license.txt">GPL-3.0-or-later</a>
                </p>
              )}
            </section>
          </>
        )}
      </div>
      <AccountHints admin={account.admin} pad={pad} />
    </main>
  );
}
