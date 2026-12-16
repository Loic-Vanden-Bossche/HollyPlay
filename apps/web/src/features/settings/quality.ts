// The same resolver drives the preview and Moonlight's constructor. Only
// explicit choices are stored. Never pass an "auto" string to a numeric field.
export type Setting = string | number | boolean;
export type Overrides = Partial<Record<string, Setting>>;
export type Role = {
  permissions: Record<string, boolean | number | undefined>;
  default_settings: {
    controllerConfig?: Record<string, boolean>;
    [key: string]: unknown;
  };
};
export const storageKey = 'hollyplay.stream.preferences.v1';
export const codecs = { av1: 'AV1', h265: 'HEVC', h264: 'H.264' };
export type Codec = keyof typeof codecs;
export const sizes = {
  '720p': [1280, 720],
  '1080p': [1920, 1080],
  '1440p': [2560, 1440],
  '4k': [3840, 2160],
} as const;
type Size = keyof typeof sizes;
export const mouseModes = ['follow', 'relative', 'localCursor', 'pointAndDrag'];
export const touchModes = ['mouseRelative', 'localCursor', 'pointAndDrag', 'touch'];
export function preferences(): Overrides {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(storageKey) || '{}');
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}
export function maxRate(role: Role) {
  const max = Number(role.permissions.maximum_bitrate_kbps);
  return max > 0 ? Math.min(20000, Math.floor(max)) : 20000;
}

type Connection = { saveData?: boolean; effectiveType?: string; downlink?: number; rtt?: number };
export function networkBudget(info: Connection = {}, sampleMbps?: number) {
  // Leave headroom for audio, jitter and other traffic. Some browsers round
  // downlink to 10 even on fast links. Prefer recent same-origin transfers.
  if (info.saveData || /2g/.test(info.effectiveType || '')) return 2000;
  let budget = 20000;
  const estimate = sampleMbps ?? (info.downlink && info.downlink < 10 ? info.downlink : undefined);
  if (estimate && estimate > 0)
    budget = Math.min(budget, Math.max(1000, Math.floor(estimate * 0.68) * 1000));
  if (info.effectiveType === '3g' || (info.rtt || 0) >= 300) budget = Math.min(budget, 4000);
  else if ((info.rtt || 0) >= 160) budget = Math.min(budget, 10000);
  return budget;
}
function bandwidth() {
  const info = (navigator as Navigator & { connection?: Connection }).connection;
  const rates = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
    .filter(
      (r) =>
        r.name.startsWith(location.origin + '/') &&
        r.transferSize >= 64000 &&
        r.responseEnd > r.responseStart &&
        performance.now() - r.responseEnd < 60000,
    )
    .map((r) => (r.transferSize * 0.008) / (r.responseEnd - r.responseStart))
    .sort((a, b) => a - b);
  return networkBudget(info, rates[Math.floor(rates.length / 2)]);
}

type Support = 'hardware' | 'smooth' | 'unknown' | 'unsupported';
type Probe = (
  codec: Codec,
  width: number,
  height: number,
  fps: number,
  bitrate: number,
) => Promise<Support>;
function timeout<T>(promise: Promise<T>, fallback: T, ms: number) {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(resolve, () => resolve(fallback)).finally(() => clearTimeout(timer));
  });
}
const decoder: Probe = async (codec, width, height, fps, bitrate) => {
  // Mirror the WebCodecs restrictions of the pinned Moonlight adapter.
  if (codec === 'av1' && /Firefox\//.test(navigator.userAgent)) return 'unsupported';
  const pixels = width * height * fps;
  const level =
    pixels <= 1280 * 720 * 60 ? 0 : pixels <= 1920 * 1080 * 60 ? 1 : pixels <= 3840 * 2160 * 30 ? 2 : 3;
  const profile = {
    av1: 'av01.0.' + ['05', '09', '12', '13'][level] + 'M.08',
    h265: 'hvc1.1.6.L' + [93, 123, 150, 153][level] + '.B0',
    h264: 'avc1.6400' + ['20', '2A', '33', '34'][level],
  }[codec];
  const contentType = 'video/mp4; codecs="' + profile + '"';
  const media = await navigator.mediaCapabilities
    ?.decodingInfo?.({
      type: 'media-source',
      video: { contentType, width, height, framerate: fps, bitrate: bitrate * 1000 },
    })
    .catch(() => null);
  const config =
    typeof VideoDecoder !== 'undefined'
      ? await VideoDecoder.isConfigSupported({
          codec: profile,
          codedWidth: width,
          codedHeight: height,
          optimizeForLatency: true,
        }).catch(() => null)
      : null;
  if (media && (!media.supported || !media.smooth)) return 'unsupported';
  if (!config?.supported && !globalThis.MediaSource?.isTypeSupported?.(contentType))
    return 'unsupported';
  if (!media) return 'unknown';
  return media.powerEfficient ? 'hardware' : 'smooth';
};
async function refreshRate() {
  if (document.hidden) return 60;
  const samples: number[] = [];
  let previous = 0;
  const deadline = performance.now() + 260;
  const measure = new Promise<number>((resolve) => {
    const frame = (now: number) => {
      if (previous && now > previous) samples.push(now - previous);
      previous = now;
      if (samples.length < 7 && !document.hidden && performance.now() < deadline)
        requestAnimationFrame(frame);
      else resolve(Math.round(1000 / (samples.sort((a, b) => a - b)[3] || 16.67)));
    };
    requestAnimationFrame(frame);
  });
  return timeout(measure, 60, 260);
}
export function inputs(role: Role | undefined, p: Overrides) {
  const defaults = role?.default_settings.controllerConfig;
  const mode = (key: string, list: string[]) =>
    typeof p[key] === 'string' && list.includes(p[key]) ? p[key] : list[0]!;
  return {
    mouseMode: mode('mouseMode', mouseModes),
    touchMode: mode('touchMode', touchModes),
    controllerConfig: {
      ...defaults,
      invertAB: typeof p.invertAB === 'boolean' ? p.invertAB : (defaults?.invertAB ?? true),
      invertXY: typeof p.invertXY === 'boolean' ? p.invertXY : (defaults?.invertXY ?? true),
    },
  };
}

export interface Device {
  width: number;
  height: number;
  hz: number;
  budget: number;
  fullscreen: boolean;
}
export async function device(): Promise<Device> {
  const scale = window.devicePixelRatio || 1;
  return {
    width: Math.round(screen.width * scale),
    height: Math.round(screen.height * scale),
    hz: await refreshRate(),
    budget: bandwidth(),
    fullscreen: !!document.fullscreenEnabled,
  };
}
export function allowed(role: Role) {
  return (Object.keys(codecs) as Codec[]).filter(
    (c) => role.permissions['allow_codec_' + c] ?? c === 'h264',
  );
}

export async function selectVideo(role: Role, p: Overrides, d: Device, probe: Probe = decoder) {
  const max = maxRate(role);
  const manualRate =
    typeof p.bitrate === 'number' && p.bitrate > 0 ? Math.min(max, Math.round(p.bitrate)) : undefined;
  const budget = manualRate ?? Math.min(max, d.budget);
  const short = Math.min(d.width, d.height);
  const manualSize =
    typeof p.videoSize === 'string' && Object.hasOwn(sizes, p.videoSize)
      ? (p.videoSize as Size)
      : undefined;
  const manualFps = typeof p.fps === 'number' && [30, 60, 90, 120].includes(p.fps) ? p.fps : undefined;
  const native = p.videoSize === 'native' && innerWidth <= 7680 && innerHeight <= 4320;
  const available = allowed(role);
  const forced = available.find((c) => p.videoCodec === c);
  let size: Size =
    manualSize ??
    (budget < 9500 || short <= 820 ? '720p' : short >= 1400 && budget >= 18000 ? '1440p' : '1080p');
  let fps = manualFps ?? (budget < 5000 ? 30 : 60);
  if (!manualFps && budget >= 18000 && size !== '1440p' && size !== '4k' && !native)
    fps = d.hz >= 115 ? 120 : d.hz >= 88 ? 90 : 60;
  // Probe at the proposed resolution and cadence, then back off if decoding
  // at that load is not demonstrably smooth and efficient.
  for (;;) {
    const [width, height] = native ? [innerWidth, innerHeight] : sizes[size];
    const supported = await Promise.all(
      available.map(async (codec) => ({
        codec,
        level: await timeout(probe(codec, width, height, fps, budget), 'unknown', 450),
      })),
    );
    const efficient = supported.find((x) => x.level === 'hardware');
    const chosen =
      supported.find((x) => x.codec === forced && x.level !== 'unsupported') ??
      efficient ??
      supported.find((x) => x.codec === 'h264' && x.level === 'smooth') ??
      supported.find((x) => x.level === 'smooth') ??
      supported.find((x) => x.codec === 'h264' && x.level === 'unknown');
    const codec = chosen?.codec ?? (available.includes('h264') ? 'h264' : (available[0] ?? 'h264'));
    const fast = chosen?.level === 'hardware';
    if (!manualFps && fps > 60 && (!fast || (codec === 'h264' && height > 720))) {
      fps = 60;
      continue;
    }
    if (!native && !manualSize && size === '1440p' && (!fast || codec === 'h264')) {
      size = '1080p';
      continue;
    }
    if (
      !native &&
      !manualSize &&
      size === '1080p' &&
      (!chosen || (codec === 'h264' && budget < 12500))
    ) {
      size = '720p';
      continue;
    }
    if (!manualFps && fps > 30 && !chosen) {
      fps = 30;
      continue;
    }
    const target = height <= 720 ? 9000 : height <= 1080 ? (codec === 'h264' ? 18000 : 16000) : 20000;
    return {
      videoSize: native ? 'native' : size,
      fps,
      bitrate:
        manualRate ??
        Math.min(budget, Math.round((target * (fps > 60 ? 1.35 : fps === 30 ? 0.65 : 1)) / 500) * 500),
      videoCodec: codec,
      dataTransport: 'websocket',
      hdr: false,
      enterFullscreenOnStreamStart:
        typeof p.enterFullscreenOnStreamStart === 'boolean'
          ? p.enterFullscreenOnStreamStart
          : d.fullscreen,
      supported: supported.filter((x) => x.level !== 'unsupported').map((x) => x.codec),
      allowed: available,
    };
  }
}
export type Video = Awaited<ReturnType<typeof selectVideo>>;
export let current: Video | undefined;
let initial: Overrides = {};
export function matchesStream(p: Overrides) {
  return ['videoSize', 'fps', 'bitrate', 'videoCodec', 'enterFullscreenOnStreamStart'].every(
    (key) => initial[key] === p[key],
  );
}

export async function prepareStream(role: Role) {
  const p = preferences();
  // Rescue only this connection. The saved settings remain available in Options.
  if (
    typeof location !== 'undefined' &&
    new URLSearchParams(location.search).get('reconnect') === 'safe'
  ) {
    Object.assign(p, { videoSize: '720p', fps: 60, videoCodec: 'h264', bitrate: 6000 });
  }
  initial = p;
  current = await selectVideo(role, p, await device());
  return {
    ...current,
    ...inputs(role, p),
    playAudioLocal: false,
    microphone: false,
    canvasRenderer: false,
    forceVideoElementRenderer: false,
  };
}

// Intersect our probes with Moonlight's final renderer check. The portal sends
// SDR only, so never request a 10-bit or 4:4:4 profile. The host can fall back
// to any other mutually supported family if the preferred encoder is absent.
export function negotiate(renderer: Record<string, boolean>, preferred: Record<string, boolean>) {
  if (!current) return renderer;
  const keys = { h264: 'h264', h265: 'h265', av1: 'av1Main8' };
  const order = [current.videoCodec, ...current.supported].filter((c) => current?.allowed.includes(c));
  const available = order.filter((c) => renderer[keys[c]]);
  const first = available[0];
  // MediaCapabilities may not recognize the exact profile the player uses.
  // Leave the final compatibility check to the renderer in this case.
  const fallback = current.allowed.filter((c) => renderer[keys[c]]);
  const selected = first ?? (fallback.includes('h264') ? 'h264' : fallback[0]);
  if (!selected) throw new Error('No compatible video codec');
  if (!first) available.push(selected);
  for (const key of Object.keys(preferred)) preferred[key] = key === keys[selected];
  return Object.fromEntries(available.map((c) => [keys[c], true]));
}

export function actualCodec() {
  const reported = window.app?.getStream?.()?.transport?.connectData?.videoSetup?.codec;
  if (reported?.startsWith('av1')) return 'AV1';
  if (reported?.startsWith('h265')) return 'HEVC';
  if (reported?.startsWith('h264')) return 'H.264';
  return undefined;
}
