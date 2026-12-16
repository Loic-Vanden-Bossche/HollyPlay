export {};
type Packet = Uint8Array<ArrayBuffer>;
interface Relay {
  device: HIDDevice;
  releaseRelay: () => void;
  socket?: WebSocket;
  ready: boolean;
  rumble: number;
  sentRumble: number;
  triggerSequence: number;
  hapticSequence: number;
  lastHapticAt: number;
  lastKeepaliveAt: number;
  lastInputAt: number;
  audio: Packet[];
  triggers?: Packet;
  lastTriggers?: Packet;
  guide?: boolean;
  effectSent?: boolean;
  inputReport?: Packet;
  onInputReport?: (event: HIDInputReportEvent) => void;
  failureMessage: string;
  writing?: Promise<void>;
  relayOpened?: boolean;
  timer?: number;
  keepalive?: number;
}
import { privateFetch } from './access';
const { t } = window.HollyLocale;
const sony = 0x054c;
const dualSense = 0x0ce6;
const button = document.querySelector<HTMLButtonElement>('#dualsense-toggle')!;
const status = document.querySelector<HTMLElement>('#dualsense-status')!;
const usbCompanion = button?.dataset.transport === 'usb';
const autoReconnect =
  (!usbCompanion || window.self !== window.top) && typeof navigator.hid?.getDevices === 'function'
    ? document.querySelector<HTMLInputElement>('#dualsense-auto')
    : null;
const transport = usbCompanion ? 'usb' : 'bluetooth';
const transportLabel = usbCompanion ? 'USB' : 'Bluetooth';
const autoReconnectKey = `hollyplay.dualsense.${transport}.auto`;
const reconnectDelay = 6000;
const connectLabel = t('Connect DualSense via {transport}', { transport: transportLabel });
const nativeGamepads = navigator.getGamepads?.bind(navigator);
const gamepadsWithoutRumble = new WeakMap<Gamepad, Gamepad>();
// The Bluetooth relay can still play feedback when the OS exposes input only through Moonlight.
const feedbackPadReport = new Uint8Array(64);
feedbackPadReport.set([1, 128, 128, 128, 128, 0, 0, 0, 8]);
feedbackPadReport[33] = feedbackPadReport[37] = 128;
let active: Relay | undefined;
let reconnectTimer: number | undefined;
let pageActive = true;

function isDualSense(gamepad: Gamepad | null): gamepad is Gamepad {
  return !!gamepad && /dualsense|054c.*0ce6/i.test(gamepad.id);
}

function outputReportIds(collections?: HIDCollectionInfo[]): Set<number> {
  const ids = new Set<number>();
  for (const collection of collections ?? []) {
    for (const report of collection?.outputReports ?? []) {
      if (report?.reportId !== undefined) ids.add(report.reportId);
    }
    for (const id of outputReportIds(collection?.children)) ids.add(id);
  }
  return ids;
}

function supportsTransport(device: HIDDevice, useUsb = usbCompanion) {
  const reports = outputReportIds(device?.collections);
  return useUsb ? reports.has(0x02) : reports.has(0x31) && reports.has(0x32);
}

function autoReconnectEnabled(mode: string) {
  try {
    return localStorage.getItem(`hollyplay.dualsense.${mode}.auto`) !== 'off';
  } catch {
    return true;
  }
}

function acquireRelay(): Promise<null | (() => void)> {
  if (!navigator.locks) return Promise.resolve(() => {});
  return new Promise((resolve) => {
    void navigator.locks
      .request('hollyplay-dualsense-relay', { ifAvailable: true }, (lock) => {
        if (!lock) return resolve(null);
        return new Promise<void>((release) => resolve(release));
      })
      .catch(() => resolve(() => {}));
  });
}

function scheduleReconnect(delay = 0) {
  clearTimeout(reconnectTimer);
  if (pageActive && autoReconnect?.checked && !active) {
    reconnectTimer = window.setTimeout(() => void connect(true), delay);
  }
}

function setAutoReconnect(enabled: boolean) {
  if (!autoReconnect) return;
  autoReconnect.checked = enabled;
  try {
    localStorage.setItem(autoReconnectKey, enabled ? 'on' : 'off');
  } catch {
    // Keep using the preference for this page when browser storage is unavailable.
  }
  scheduleReconnect();
}

function feedbackFailure(message: string, error: unknown) {
  console.warn(message, error);
  return error instanceof Error && error.name ? `${message} (${error.name})` : message;
}

function withoutStandardRumble(gamepad: Gamepad) {
  let filtered = gamepadsWithoutRumble.get(gamepad);
  if (!filtered) {
    filtered = new Proxy(gamepad, {
      get(target, property) {
        if (property === 'vibrationActuator') return null;
        if (property === 'hapticActuators') return [];
        return Reflect.get(target, property, target) as unknown;
      },
    });
    gamepadsWithoutRumble.set(gamepad, filtered);
  }
  return filtered;
}

if (!usbCompanion && navigator.hid && nativeGamepads) {
  navigator.getGamepads = () => {
    const gamepads = nativeGamepads();
    return active?.ready && (active.rumble !== 0 || performance.now() - active.lastHapticAt < 120)
      ? Array.from(gamepads, (gamepad) =>
          isDualSense(gamepad) ? withoutStandardRumble(gamepad) : gamepad,
        )
      : gamepads;
  };
}

function bluetoothPayload(report: Packet) {
  // Sony computes CRC-32 over the HIDP output prefix followed by the report ID and payload.
  let crc = 0xffffffff;
  for (let index = -1; index < report.length - 4; index++) {
    crc ^= index < 0 ? 0xa2 : report[index]!;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  new DataView(report.buffer).setUint32(report.length - 4, crc ^ 0xffffffff, true);
  return report.subarray(1);
}

function triggerReport(packet: Packet, sequence: number) {
  const report = new Uint8Array(78);
  report.set([0x31, (sequence & 15) << 4, 0x10, packet[1]! & 12]);
  report.set(packet.subarray(2, 13), 13);
  report.set(packet.subarray(13, 24), 24);
  return bluetoothPayload(report);
}

function sendTriggers(state: Relay, packet: Packet) {
  if (usbCompanion) {
    // WebHID carries the USB report ID separately from its payload.
    const report = new Uint8Array(47);
    report[0] = packet[1]! & 12;
    report.set(packet.subarray(2, 13), 10);
    report.set(packet.subarray(13, 24), 21);
    return state.device.sendReport(0x02, report);
  }
  return state.device.sendReport(0x31, triggerReport(packet, state.triggerSequence++));
}

function resetTriggers(state: Relay) {
  const off = new Uint8Array(24);
  off[1] = 12;
  off[2] = off[13] = 0x05;
  return sendTriggers(state, off);
}

function rumbleReport(motors: [number, number], sequence: number) {
  const report = new Uint8Array(78);
  report.set([0x31, (sequence & 15) << 4, 0x10, 0x03, 0, motors[0], motors[1]]);
  return bluetoothPayload(report);
}

function hapticReport(samples: Packet, sequence: number) {
  const report = new Uint8Array(142);
  report.set([0x32, (sequence & 15) << 4, 0x91, 7, 0xfe, 0, 0, 0, 0, 0xff, sequence, 0x92, 64]);
  report.set(samples, 13);
  return bluetoothPayload(report);
}

function keepFeedbackPadAlive(state: Relay) {
  if (state.socket?.readyState !== WebSocket.OPEN) return;
  const now = performance.now();
  const inputAge = now - state.lastInputAt;
  if (usbCompanion && state.ready && inputAge > 2000) {
    void disconnect(state, t('USB input was lost. The relay has disconnected.'), true);
    return;
  }
  const input = inputAge <= 500 ? state.inputReport : usbCompanion ? null : feedbackPadReport;
  if (input && now - state.lastKeepaliveAt >= 8 && state.socket.bufferedAmount <= 512) {
    // Keep the virtual device connected, without forwarding menu navigation to the game.
    const menu =
      document.documentElement.hasAttribute('data-menu') ||
      (usbCompanion && window.frameElement?.hasAttribute('data-menu'));
    state.socket.send(menu ? feedbackPadReport : input);
    state.lastKeepaliveAt = now;
  }
}

async function disconnect(state: Relay, message: string, retry = false) {
  if (active !== state) return;
  clearInterval(state.timer);
  clearInterval(state.keepalive);
  if (state.onInputReport) state.device.removeEventListener('inputreport', state.onInputReport);
  state.socket?.close();
  active = undefined;
  button.textContent = connectLabel;
  button.disabled = true;
  status.textContent = message;
  if (state.device.opened) {
    try {
      await state.writing;
      if (state.sentRumble || state.rumble) {
        await state.device.sendReport(0x31, rumbleReport([0, 0], state.triggerSequence++));
      }
      await resetTriggers(state);
    } catch {
      // The OS may already have unplugged the controller.
    } finally {
      await state.device.close().catch(() => {});
    }
  }
  state.releaseRelay();
  button.disabled = false;
  if (retry) scheduleReconnect(reconnectDelay);
}

function playFeedback(state: Relay) {
  if (!state.ready || state.writing || active !== state) return;
  const triggers = state.triggers;
  state.triggers = undefined;
  const samples = state.audio.shift();
  const now = performance.now();
  const hapticsActive = now - state.lastHapticAt < 120;
  const rumble = hapticsActive ? 0 : state.rumble;
  const changeRumble = rumble !== state.sentRumble;
  if (!triggers && !samples && !changeRumble) return;
  const playback = (async () => {
    if (triggers) {
      await sendTriggers(state, triggers);
      if (
        !state.effectSent &&
        ((triggers[1]! & 4 && triggers[2] !== 0 && triggers[2] !== 5) ||
          (triggers[1]! & 8 && triggers[13] !== 0 && triggers[13] !== 5))
      ) {
        state.effectSent = true;
        if (active === state)
          status.textContent = t('Trigger effect sent to the DualSense via {transport}.', {
            transport: transportLabel,
          });
      }
    }
    if (changeRumble && active === state) {
      await state.device.sendReport(
        0x31,
        rumbleReport([rumble & 255, rumble >> 8], state.triggerSequence++),
      );
      state.sentRumble = rumble;
    }
    if (hapticsActive && samples && active === state) {
      await state.device.sendReport(0x32, hapticReport(samples, state.hapticSequence++ & 255));
    }
  })();
  state.writing = playback
    .catch((error) => {
      void disconnect(
        state,
        feedbackFailure(t('Chrome couldn’t send the effect to the DualSense.'), error),
      );
    })
    .finally(() => {
      state.writing = undefined;
      if (usbCompanion && state.triggers) playFeedback(state);
    });
}

async function openController(state: Relay) {
  const { device } = state;
  state.failureMessage = t('Couldn’t open the DualSense HID interface.');
  await device.open();
  if (active !== state) {
    await device.close().catch(() => {});
    return;
  }
  state.failureMessage = usbCompanion
    ? t('Chrome couldn’t send the DualSense USB HID report.')
    : t('Chrome couldn’t send the DualSense Bluetooth HID report.');
  await resetTriggers(state);
  if (active === state) {
    state.onInputReport = ({ reportId, data }) => {
      const expectedId = usbCompanion ? 0x01 : 0x31;
      const expectedLength = usbCompanion ? 63 : 77;
      if (active !== state || reportId !== expectedId || data?.byteLength !== expectedLength) return;
      // Bluetooth adds one header byte before the common 63-byte input and trailing metadata/CRC.
      const payloadOffset = data.byteOffset + (usbCompanion ? 0 : 1);
      state.inputReport ??= new Uint8Array(64);
      state.inputReport[0] = 0x01;
      state.inputReport.set(new Uint8Array(data.buffer, payloadOffset, 63), 1);
      // The PS button is bit zero of the third button byte in the common report.
      // Some platforms deliver it through WebHID only. Keep it local to the menu.
      if (!usbCompanion || window.frameElement) {
        const guide = !!(state.inputReport[10]! & 1);
        if (guide && !state.guide) window.parent.dispatchEvent(new Event('hp-guide'));
        state.guide = guide;
        state.inputReport[10] = state.inputReport[10]! & ~1;
      }
      state.lastInputAt = performance.now();
      keepFeedbackPadAlive(state);
    };
    device.addEventListener('inputreport', state.onInputReport);
  }
}

async function connect(automatic = false) {
  if (!pageActive || active || button.disabled || (automatic && !autoReconnect?.checked)) return;
  clearTimeout(reconnectTimer);
  button.disabled = true;
  let attempt: Relay | undefined;
  try {
    let device;
    if (automatic) {
      const devices = await navigator.hid.getDevices();
      if (!pageActive || !autoReconnect?.checked) return;
      const authorized = devices.filter(
        (candidate) => candidate.vendorId === sony && candidate.productId === dualSense,
      );
      if (
        !usbCompanion &&
        autoReconnectEnabled('usb') &&
        authorized.filter((candidate) => supportsTransport(candidate, true)).length === 1
      )
        return;
      const candidates = authorized.filter((candidate) => supportsTransport(candidate));
      if (candidates.length !== 1) {
        status.textContent =
          candidates.length > 1
            ? t('Multiple DualSense controllers detected via {transport}. Choose one to use.', {
                transport: transportLabel,
              })
            : '';
        return;
      }
      [device] = candidates;
    } else {
      const devices = await navigator.hid.requestDevice({
        filters: [{ vendorId: sony, productId: dualSense }],
      });
      if (!pageActive || !devices?.length) return;
      device = devices.find((candidate) => supportsTransport(candidate));
      if (!device) {
        status.textContent = usbCompanion
          ? t('Select the DualSense connected via USB.')
          : t('Select the DualSense connected via Bluetooth.');
        return;
      }
    }
    if (!device) return;
    const releaseRelay = await acquireRelay();
    if (!releaseRelay) {
      status.textContent = t('The DualSense relay is already in use in this browser.');
      if (automatic) scheduleReconnect(reconnectDelay);
      return;
    }
    if (!pageActive || (automatic && !autoReconnect?.checked)) {
      releaseRelay();
      return;
    }
    const state: Relay = {
      failureMessage: t('Couldn’t open the DualSense HID interface.'),
      device,
      releaseRelay,
      triggerSequence: 0,
      hapticSequence: 0,
      audio: [],
      ready: false,
      rumble: 0,
      sentRumble: 0,
      lastHapticAt: -Infinity,
      lastKeepaliveAt: -Infinity,
      lastInputAt: -Infinity,
    };
    attempt = active = state;
    // Automatic attempts wait for the exclusive relay before touching the physical pad.
    if (!automatic) await openController(state);
    if (active !== state) return;
    state.failureMessage = t('Couldn’t connect to the DualSense relay.');
    const url = new URL(`/api/dualsense/${transport}`, location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    state.socket = new WebSocket(url);
    state.socket.binaryType = 'arraybuffer';
    state.socket.addEventListener('message', (event) => {
      if (active !== state || !(event.data instanceof ArrayBuffer)) return;
      const packet = new Uint8Array(event.data);
      if (packet[0] === 0 && packet.length === 1 && !state.ready) {
        if (!usbCompanion) {
          for (const gamepad of Array.from(nativeGamepads?.() ?? []).filter(isDualSense)) {
            void gamepad.vibrationActuator?.reset?.()?.catch(() => {});
          }
        }
        state.ready = true;
        button.textContent = t('Disconnect DualSense');
        button.disabled = false;
        status.textContent = usbCompanion
          ? t('USB trigger relay connected.')
          : t('DualSense connected to the gaming session.');
      } else if (packet[0] === 1 && packet.length === 24) {
        if (!state.lastTriggers || packet.some((byte, index) => byte !== state.lastTriggers?.[index])) {
          state.triggers = state.lastTriggers = packet;
          if (usbCompanion) playFeedback(state);
        }
      } else if (!usbCompanion && packet[0] === 2 && packet.length === 65) {
        const samples = packet.subarray(1);
        if (samples.some(Boolean)) state.lastHapticAt = performance.now();
        state.audio.push(samples);
        if (state.audio.length > 3) state.audio.shift();
      } else if (!usbCompanion && packet[0] === 3 && packet.length === 3) {
        state.rumble = packet[1]! | (packet[2]! << 8);
      }
    });
    state.socket.addEventListener('open', () => {
      void (async () => {
        if (active !== state) return;
        state.relayOpened = true;
        if (automatic) {
          if (!autoReconnect?.checked) {
            await disconnect(state, '');
            return;
          }
          try {
            await openController(state);
          } catch (error) {
            await disconnect(state, feedbackFailure(state.failureMessage, error));
            return;
          }
          if (active !== state) return;
          if (!autoReconnect?.checked) {
            await disconnect(state, '');
            return;
          }
        }
        status.textContent =
          usbCompanion && !state.inputReport
            ? t('Waiting for USB input. Move a stick on your DualSense.')
            : t('DualSense detected. Waiting for the game relay…');
        keepFeedbackPadAlive(state);
        state.keepalive = window.setInterval(() => keepFeedbackPadAlive(state), usbCompanion ? 750 : 16);
      })();
    });
    state.socket.addEventListener('close', () => {
      void (async () => {
        if (active !== state) return;
        if (state.ready) {
          await disconnect(state, t('DualSense effects disabled.'), true);
          return;
        }
        if (usbCompanion && state.relayOpened && !state.inputReport) {
          await disconnect(
            state,
            t('Chrome received no USB input from the DualSense. The relay remains off.'),
          );
          return;
        }
        const session = await privateFetch('/api/hosts', {
          cache: 'no-store',
          signal: AbortSignal.timeout(2500),
        }).catch(() => undefined);
        const expired = session?.status === 401 || session?.status === 409;
        const message = expired
          ? t('Session expired. Sign in to HollyPlay again.')
          : state.relayOpened
            ? t('The relay responded, but the virtual controller didn’t start.')
            : autoReconnect?.checked
              ? t('Waiting for the gaming session relay…')
              : t('Couldn’t reach the DualSense relay. Check that the gaming session is open.');
        await disconnect(state, message, !expired);
      })();
    });
    if (!usbCompanion) state.timer = window.setInterval(() => playFeedback(state), (1000 * 32) / 3000);
    status.textContent = t('Connecting DualSense…');
  } catch (error) {
    const message = feedbackFailure(
      attempt?.failureMessage ?? t('The browser didn’t grant access to the DualSense.'),
      error,
    );
    if (attempt) await disconnect(attempt, message);
    else status.textContent = message;
  } finally {
    if (!active) button.disabled = false;
  }
}

if (navigator.hid && button && status) {
  button.hidden = false;
  button.addEventListener('click', () => {
    if (active) {
      if (autoReconnect) setAutoReconnect(false);
      void disconnect(active, t('DualSense disconnected.'));
    } else {
      void connect();
    }
  });
  navigator.hid.addEventListener('disconnect', (event) => {
    if (active?.device === event.device) void disconnect(active, t('DualSense disconnected.'), true);
    else scheduleReconnect();
  });
  if (autoReconnect) {
    autoReconnect.checked = autoReconnectEnabled(transport);
    autoReconnect.closest('label')!.hidden = false;
    autoReconnect.addEventListener('change', () => {
      setAutoReconnect(autoReconnect.checked);
      if (!autoReconnect?.checked && !active) status.textContent = '';
    });
    navigator.hid.addEventListener('connect', () => scheduleReconnect());
    scheduleReconnect();
  }
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    pageActive = true;
    scheduleReconnect();
  });
  window.addEventListener('pagehide', () => {
    pageActive = false;
    clearTimeout(reconnectTimer);
    if (active) void disconnect(active, '');
  });
} else if (usbCompanion) {
  status.textContent = t('Open this page in Chrome or Edge to use the DualSense.');
}
