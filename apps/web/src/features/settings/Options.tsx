import { Icon as Glyph, type IconName } from '../../Icon';
import { useState, useRef, useEffect, type CSSProperties } from 'react';
import {
  actualCodec,
  allowed,
  codecs,
  current,
  device,
  inputs,
  matchesStream,
  maxRate,
  preferences,
  selectVideo,
  storageKey,
  type Role,
  type Setting,
  type Video,
  type Overrides,
  type Device,
} from './quality';
export type { Role } from './quality';
import { type Launch as Game } from '../../types';
const { t, locale, language } = window.HollyLocale;
export interface Viewer {
  game?: { cover?: string | null; title: string };
  home: () => void;
  reconnect: () => void;
  pause: () => void;
  resume: () => void;
  getVolume: () => number;
  setVolume: (volume: number) => void;
  command: (id: number) => void;
  fullscreen: () => Promise<void>;
  quit: (target: Game) => Promise<void>;
  stop: () => Promise<void>;
}
type Input = Record<string, Setting | Record<string, boolean>> & {
  controllerConfig?: Record<string, boolean>;
};
declare global {
  interface Window {
    app?: import('../../types').Moonlight & {
      getInputConfig?: () => Input;
      setInputConfig?: (next: Input) => void;
    };
  }
}
export function Volume({ viewer }: { viewer: Viewer }) {
  const [volume, set] = useState(viewer.getVolume);
  const previous = useRef(volume || 100);
  const change = (next: number) => {
    const n = Math.min(100, Math.max(0, next));
    if (n) previous.current = n;
    set(n);
    viewer.setVolume(n);
  };
  return (
    <div className="hp-volume">
      <button
        aria-label={volume ? t('Mute') : t('Unmute')}
        onClick={() => change(volume ? 0 : previous.current)}
      >
        <Glyph name={volume ? 'sound' : 'muted'} />
      </button>
      <span>Volume</span>
      <input
        aria-label={t('Game volume')}
        type="range"
        min={0}
        max={100}
        step={5}
        value={volume}
        style={{ '--level': volume + '%' } as CSSProperties}
        ref={(node) => {
          if (node) Object.assign(node, { adjust: (delta: number) => change(volume + delta * 5) });
        }}
        onChange={(e) => change(+e.currentTarget.value)}
      />
      <output>{(volume / 100).toLocaleString(locale, { style: 'percent' })}</output>
    </div>
  );
}
type Item = [Setting, string];
const settingIcons = {
  videoSize: 'screen',
  fps: 'speed',
  bitrate: 'stats',
  videoCodec: 'chip',
  dataTransport: 'wifi',
  enterFullscreenOnStreamStart: 'full',
  hdr: 'sun',
  mouseMode: 'mouse',
  touchMode: 'touch',
  invertAB: 'switch',
  invertXY: 'switch',
} satisfies Record<string, IconName>;
type SettingKey = keyof typeof settingIcons;
function Choice({
  icon,
  label,
  list,
  initial,
  change,
}: {
  label: string;
  list: Item[];
  icon: IconName;
  initial: unknown;
  change: (value: Setting) => void;
}) {
  const index = Math.max(
    0,
    list.findIndex(([value]) => value === initial),
  );
  const adjust = (delta: number) => {
    if (list.length < 2) return;
    const next = (index + delta + list.length) % list.length;
    change(list[next]![0]);
  };
  return (
    <button
      className="hp-choice"
      aria-disabled={list.length === 1}
      ref={(node) => {
        if (node) Object.assign(node, { adjust });
      }}
      onClick={() => adjust(1)}
    >
      <Glyph name={icon} />
      <span>{label}</span>
      <strong>
        {index === 0 && <small className="hp-auto">Auto</small>}
        {list[index]?.[1] || '…'}
      </strong>
      {list.length > 1 && <Glyph name="right" />}
    </button>
  );
}
export function Tile({
  label,
  icon,
  action,
  style = '',
}: {
  label: string;
  icon: IconName;
  action: () => unknown;
  style?: string;
}) {
  return (
    <button
      className={'hp-tile ' + style}
      onClick={() => {
        void action();
      }}
    >
      <Glyph name={icon} />
      <span>{label}</span>
    </button>
  );
}
export function DualSense() {
  const frame = document.querySelector<HTMLIFrameElement>('.hg-dualsense-usb');
  return (
    <>
      {(
        [
          ['Bluetooth', document],
          ['USB', frame?.contentDocument],
        ] as const
      ).map(([name, source]) => {
        const connect = source?.querySelector<HTMLButtonElement>('#dualsense-toggle');
        if (!connect || connect.hidden) return null;
        const auto = source?.querySelector<HTMLInputElement>('#dualsense-auto');
        return (
          <Fragment key={name}>
            <button disabled={connect.disabled} className="hp-tile" onClick={() => connect.click()}>
              <Glyph name={name === 'USB' ? 'usb' : 'bluetooth'} />
              <span>
                {connect.textContent
                  ?.replace(language === 'fr' ? ' la DualSense' : ' DualSense via', '')
                  .replace(' DualSense', '')}
              </span>
            </button>
            {auto && !auto.closest('label')?.hidden && (
              <Tile
                label={auto.checked ? t('Auto-reconnect on') : t('Auto-reconnect off')}
                icon="reset"
                action={() => auto.click()}
              />
            )}
            <p>{source?.querySelector('#dualsense-status')?.textContent}</p>
          </Fragment>
        );
      })}
    </>
  );
}
import { Fragment, type ReactNode } from 'react';
export function Options({
  video,
  viewer,
  role,
  announce,
  close,
}: {
  video: boolean;
  viewer: Viewer | null;
  role?: Role;
  announce: (s: string) => void;
  close: () => void;
}) {
  const live = !!viewer;
  const items: ReactNode[] = [];
  const [manual, setManual] = useState(preferences);
  const [display, setDisplay] = useState<Device>();
  const [preview, setPreview] = useState<Video>();
  const [reported, setReported] = useState(actualCodec);
  useEffect(() => {
    if (!video) return;
    let active = true;
    void device().then((d) => {
      if (active) setDisplay(d);
    });
    const timer = live ? window.setInterval(() => setReported(actualCodec()), 1000) : undefined;
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [video, live]);
  useEffect(() => {
    if (!video || !role || !display) return;
    let active = true;
    void selectVideo(role, manual, display).then((v) => {
      if (active) setPreview(v);
    });
    return () => {
      active = false;
    };
  }, [video, role, manual, display]);
  function save(key?: SettingKey, value?: Setting) {
    const next: Overrides = key ? { ...manual } : {};
    if (key) {
      if (value === 'auto') delete next[key];
      else next[key] = value;
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setManual(next);
    } catch {
      announce(t('This browser couldn’t save your settings.'));
      return;
    }
    if (live && (!key || !video)) {
      window.app?.setInputConfig?.(inputs(role, next));
    }
    announce(
      live
        ? !key || video
          ? t('Saved. Reconnect to apply your changes.')
          : t('Applied to this game and saved on this device.')
        : t('Saved on this device.'),
    );
  }
  function tile(label: string, icon: IconName, action: () => unknown, style = '') {
    items.push(<Tile key={label} {...{ label, icon, action, style }} />);
  }
  function choice(
    label: string,
    key: SettingKey,
    choices: Item[],
    resolved?: Setting,
    autoLabel?: string,
  ) {
    const value = autoLabel ?? choices.find(([id]) => id === resolved)?.[1];
    const list: Item[] = [['auto', value ?? '…'], ...choices];
    items.push(
      <Choice
        key={key}
        icon={settingIcons[key]}
        label={label}
        list={list}
        initial={manual[key] ?? 'auto'}
        change={(v) => save(key, v)}
      />,
    );
  }
  const yesNo: Item[] = [
    [true, t('Yes')],
    [false, t('No')],
  ];
  function videoPage() {
    if (!role) {
      items.push(<p key="loading">{t('Loading account settings…')}</p>);
      return;
    }
    const max = maxRate(role);
    const rate = (n: number) => t('{value} Mbps', { value: (n / 1000).toLocaleString(locale) });
    const frame = (n: number) => t('{value} fps', { value: n });
    const rates = [...new Set([2000, 3000, 5000, 8000, 10000, 12000, 15000, 18000, 20000, max])]
      .filter((n) => n <= max)
      .sort((a, b) => a - b);
    const videoEl = document.querySelector('video');
    const active = live ? current : undefined;
    const auto = active && matchesStream(manual) ? active : preview;
    if (active) {
      const dimensions = videoEl?.videoHeight
        ? videoEl.videoWidth + ' × ' + videoEl.videoHeight
        : active.videoSize;
      items.push(
        <p key="stream" className="hp-current">
          {t('Current stream')} · {reported ?? t('Connecting…')} · {dimensions} · {frame(active.fps)} ·{' '}
          {t('Target {rate}', { rate: rate(active.bitrate) })}
        </p>,
      );
    }
    choice(
      t('Resolution'),
      'videoSize',
      [
        ['720p', '720p'],
        ['1080p', '1080p'],
        ['1440p', '1440p'],
        ['4k', '4K'],
        ['native', 'Native'],
      ],
      auto?.videoSize,
    );
    choice(
      t('Frame rate'),
      'fps',
      [30, 60, 90, 120].map((n) => [n, frame(n)]),
      auto?.fps,
    );
    choice(
      t('Bitrate'),
      'bitrate',
      rates.map((n) => [n, rate(n)]),
      auto?.bitrate,
      auto ? rate(auto.bitrate) : undefined,
    );
    const supported = allowed(role).filter(
      (c) => !preview || preview.supported.includes(c) || preview.videoCodec === c,
    );
    choice(
      'Codec',
      'videoCodec',
      supported.map((c) => [c, codecs[c]]),
      auto?.videoCodec,
      auto === active && reported ? reported : auto ? codecs[auto.videoCodec] : undefined,
    );
    choice('Transport', 'dataTransport', [], undefined, 'WebSocket');
    choice(
      t('Start in full screen'),
      'enterFullscreenOnStreamStart',
      yesNo,
      auto?.enterFullscreenOnStreamStart,
    );
    choice('HDR', 'hdr', [], undefined, 'SDR');
    if (viewer) tile(t('Reconnect stream'), 'reset', viewer.reconnect, 'hp-wide');
  }
  function inputPage() {
    const automatic = inputs(role, {});
    const modes: Item[] = [
      ['localCursor', t('Local cursor')],
      ['pointAndDrag', t('Drag')],
    ];
    choice(
      t('Mouse'),
      'mouseMode',
      [['follow', t('Follow')], ['relative', 'Relative'], ...modes],
      automatic.mouseMode,
    );
    choice(
      t('Touchscreen'),
      'touchMode',
      [['mouseRelative', t('Relative movement')], ...modes, ['touch', t('Touch')]],
      automatic.touchMode,
    );
    choice(t('Swap A / B'), 'invertAB', yesNo, automatic.controllerConfig.invertAB);
    choice(t('Swap X / Y'), 'invertXY', yesNo, automatic.controllerConfig.invertXY);
    if (live) {
      tile(t('Capture mouse'), 'mouse', () => {
        close();
        viewer.command(1);
      });
      tile(t('On-screen keyboard'), 'key', () => {
        close();
        viewer.command(2);
      });
      tile(t('Send a key'), 'key', () => {
        close();
        viewer.command(0);
      });
    }
  }

  if (video) videoPage();
  else inputPage();
  if (Object.keys(manual).length) tile(t('Reset all to Auto'), 'reset', () => save(), 'hp-wide');
  return <>{items}</>;
}
