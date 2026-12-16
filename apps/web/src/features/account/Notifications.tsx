import { useEffect, useState } from 'react';
import { Icon } from '../../Icon';
import { request } from '../../session';
const { t, language } = window.HollyLocale;
interface InstallEvent extends Event {
  prompt: () => Promise<unknown>;
}
let install: InstallEvent | undefined;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  install = event as InstallEvent;
});
window.addEventListener('appinstalled', () => {
  install = undefined;
});
const registration =
  'serviceWorker' in navigator
    ? navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => null)
    : null;
const supported = registration && 'PushManager' in window && 'Notification' in window;
async function sync(data: object) {
  const response = await request('admin/notifications', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return ((await response.json()) as { enabled: boolean }).enabled;
}
type Info = { publicKey: string; desktop: boolean };
export function Alerts({ refresh }: { refresh: number }) {
  const [info, setInfo] = useState<Info>();
  const [enabled, setEnabled] = useState(false);
  const [pending, setPending] = useState(true);
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    async function presence() {
      try {
        const data = (await (
          await request('admin/notifications', { signal: controller.signal })
        ).json()) as Info;
        if (active) setInfo(data);
      } catch {
        if (active) setInfo(undefined);
      }
    }
    void presence();
    const timer = window.setInterval(() => {
      if (!document.hidden) void presence();
    }, 10000);
    return () => {
      active = false;
      controller.abort();
      clearInterval(timer);
    };
  }, [refresh]);
  useEffect(() => {
    let active = true;
    async function load() {
      if (!supported) return;
      const sub = await (await registration)?.pushManager.getSubscription();
      if (sub && active) setEnabled(await sync({ endpoint: sub.endpoint, status: true }));
    }
    void load()
      .catch(() => {
        if (active) setFeedback(t('Notifications unavailable.'));
      })
      .finally(() => {
        if (active) setPending(false);
      });
    return () => {
      active = false;
    };
  }, []);
  async function toggle() {
    if (!info || pending || !supported) return;
    setPending(true);
    try {
      if (!enabled && (await Notification.requestPermission()) !== 'granted') {
        setFeedback(t('Allow notifications in your browser settings.'));
        return;
      }
      const sw = await registration;
      if (!sw) throw new Error();
      const manager = (await navigator.serviceWorker.ready).pushManager;
      const sub = await manager.getSubscription();
      if (enabled) {
        if (sub) {
          await sync({ endpoint: sub.endpoint, remove: true });
          await sub.unsubscribe();
        }
        setEnabled(false);
        setFeedback(t('Notifications disabled on this device.'));
      } else {
        const subscription =
          sub ??
          (await manager.subscribe({ userVisibleOnly: true, applicationServerKey: info.publicKey }));
        if (!(await sync({ ...subscription.toJSON(), lang: language }))) throw new Error();
        setEnabled(true);
        setFeedback(t('Game requests will appear on this device.'));
      }
    } catch {
      setFeedback(t('Notifications unavailable.'));
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <button
        className="profile-action"
        disabled={!supported || !info || pending}
        onClick={() => void toggle()}
      >
        <Icon name="bell" />
        <span>
          {enabled ? t('Disable notifications') : t('Enable notifications')}
          <small role="status">
            {feedback ||
              (!supported
                ? t('Install HollyPlay or use a compatible browser.')
                : t('Game requests on this device'))}
          </small>
        </span>
        <Icon name={enabled ? 'check' : 'right'} />
      </button>
      {!info && !pending && (
        <p className="profile-caption">{t('Windows approval agent status unknown')}</p>
      )}
      {info && (
        <p className="profile-caption">
          {info.desktop ? t('Windows approval agent connected') : t('Windows approval agent offline')}
        </p>
      )}
    </>
  );
}

export function Install() {
  const [hint, setHint] = useState('');
  const [installed, setInstalled] = useState(
    () =>
      matchMedia('(display-mode: standalone)').matches ||
      !!(navigator as Navigator & { standalone?: boolean }).standalone,
  );
  useEffect(() => {
    const done = () => setInstalled(true);
    window.addEventListener('appinstalled', done);
    return () => window.removeEventListener('appinstalled', done);
  }, []);
  if (installed) return null;
  return (
    <button
      className="profile-action"
      onClick={() => {
        const current = install;
        install = undefined;
        if (current)
          void current.prompt().catch(() => setHint(t('Use your browser menu to install HollyPlay.')));
        else setHint(t('Browser menu → Install app, or Share → Add to Home Screen.'));
      }}
    >
      <Icon name="download" />
      <span>
        {t('Install HollyPlay')}
        {hint && <small role="status">{hint}</small>}
      </span>
      <Icon name="right" />
    </button>
  );
}
