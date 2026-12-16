import assert from 'node:assert/strict';
import { selectVideo, inputs, networkBudget } from '../../apps/web/dist/quality.js';

const role = {
  permissions: {
    allow_codec_h264: true,
    allow_codec_h265: true,
    allow_codec_av1: true,
    maximum_bitrate_kbps: 20000,
  },
  default_settings: { controllerConfig: { invertAB: false, invertXY: true } },
};
const device = { width: 1920, height: 1080, hz: 60, budget: 20000, fullscreen: true };
const profile = (overrides = {}, screens = {}, levels = {}, account = role) =>
  selectVideo(
    account,
    overrides,
    { ...device, ...screens },
    async (codec) => levels[codec] ?? 'hardware',
  );
const best = await profile();
assert.equal(best.videoCodec, 'av1');
assert.equal(best.videoSize, '1080p');
assert.equal(best.fps, 60);
assert.equal(best.bitrate, 16000);
assert.equal(best.hdr, false);
assert.equal(best.enterFullscreenOnStreamStart, true);
assert.equal((await profile({}, {}, { av1: 'smooth' })).videoCodec, 'h265');
assert.equal((await profile({}, {}, { av1: 'unsupported', h265: 'smooth' })).videoCodec, 'h264');
assert.equal((await profile({}, { hz: 144 })).fps, 120);
assert.equal((await profile({}, { hz: 144 }, { av1: 'unsupported', h265: 'unsupported' })).fps, 60);
const large = await profile({}, { width: 3840, height: 2160, hz: 144 });
assert.equal(large.videoSize, '1440p');
assert.equal(large.fps, 60);
assert.equal(large.bitrate, 20000);
const limited = await profile({}, { budget: networkBudget({ saveData: true }) });
assert.equal(limited.videoSize, '720p');
assert.equal(limited.fps, 30);
assert.equal(limited.bitrate, 2000);
assert.equal(networkBudget({ downlink: 1.55 }, 80), 20000);
assert.equal(networkBudget({}, 12), 8000);
assert.equal(networkBudget({ rtt: 320 }), 4000);
const manual = await profile({
  fps: 30,
  videoSize: '720p',
  bitrate: 5000,
  videoCodec: 'h264',
  enterFullscreenOnStreamStart: false,
});
assert.equal(manual.videoCodec, 'h264');
assert.equal(manual.bitrate, 5000);
assert.equal(manual.fps, 30);
assert.equal(manual.videoSize, '720p');
assert.equal(manual.enterFullscreenOnStreamStart, false);
const restricted = await profile(
  { videoCodec: 'av1', bitrate: 40000 },
  {},
  {},
  { permissions: { maximum_bitrate_kbps: 8000 } },
);
assert.equal(restricted.videoCodec, 'h264');
assert.equal(restricted.bitrate, 8000);
const fallback = await profile({}, {}, { av1: 'unsupported', h265: 'unsupported', h264: 'unsupported' });
assert.equal(fallback.videoCodec, 'h264');
assert.equal(fallback.fps, 30);
assert.deepEqual(inputs(role, {}).controllerConfig, role.default_settings.controllerConfig);
assert.equal(inputs(role, { invertXY: false }).controllerConfig.invertXY, false);
console.log('Stream quality profiles passed');
