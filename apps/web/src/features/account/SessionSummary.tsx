import { Icon, type IconName } from '../../Icon';
import type { Game, Seat } from '../../types';
import { art } from '../library/art';
import { activityOf } from './activity';
import { Avatar } from './Avatar';

const { t, locale } = window.HollyLocale;

const states = {
  checking: ['clock', t('Checking the PC…')],
  starting: ['clock', t('Starting up')],
  stopping: ['power', t('Shutting down')],
  free: ['check', t('PC available'), t('No gaming session is open.')],
  idle: ['screen', t('No player connected'), t('Windows is still open. No stream is active.')],
  launching: ['clock', t('Launch in progress')],
  reserved: ['screen', t('Session on standby'), t('Windows is still open. No stream is active.')],
  offline: ['moon', t('PC offline')],
} satisfies Record<string, [IconName, string, string?]>;

export function SessionSummary({ seat, catalog }: { seat?: Seat; catalog: Game[] }) {
  const activity = activityOf(seat);
  if (activity !== 'web' && activity !== 'native') {
    const [icon, label, detail] = states[activity];
    return (
      <div role="status" className="session-summary" data-activity={activity}>
        <div className="profile-live">
          <Icon name={icon} />
          <div>
            <strong>{label}</strong>
            {(activity === 'reserved' || activity === 'launching') && seat?.player && (
              <bdi>{seat.player}</bdi>
            )}
            {detail && <span>{detail}</span>}
          </div>
        </div>
      </div>
    );
  }
  if (!seat) return null;
  const web = activity === 'web';
  const game = web && seat.title ? catalog.find((g) => g.launchTitle === seat.title) : undefined;
  const title = seat.title === 'Desktop' ? t('Windows gaming desktop') : game?.title || seat.title;
  const minutes = seat.connectedAt
    ? Math.max(0, Math.floor((Date.now() - seat.connectedAt) / 60000))
    : 0;
  return (
    <div role="status" className="session-summary" data-activity={activity}>
      <div className="session-banner">
        <strong className="session-indicator">{t('Live')}</strong>
        <span>{web ? t('Web stream') : t('Moonlight app')}</span>
      </div>
      <div className="profile-live">
        {web && seat.player ? (
          <Avatar person={{ name: seat.player, picture: seat.picture }} />
        ) : (
          <Icon name={web ? 'wifi' : 'moon'} />
        )}
        <div>
          <b dir="auto">{web && seat.player ? seat.player : t('Player connected')}</b>
          {web && seat.email && seat.email !== seat.player && <span>{seat.email}</span>}
          {!web && <span>{t('Native device · No Google identity')}</span>}
        </div>
      </div>
      {web && title && (
        <div className="session-detail">
          {game?.cover ? (
            <img
              key={game.id}
              alt=""
              src={art(game, 'cover')}
              onError={(e) => (e.currentTarget.hidden = true)}
            />
          ) : (
            <Icon name="pad" />
          )}
          <div>
            <span>{title}</span>
            {seat.connectedAt && (
              <small>
                {t('Connected since {time}', {
                  time: new Date(seat.connectedAt).toLocaleTimeString(locale, {
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
                })}
                {' · '}
                {minutes ? t('{count} min', { count: minutes }) : t('Just now')}
              </small>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
