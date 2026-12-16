import assert from 'node:assert/strict';
import { audioOutput } from '../../apps/web/moonlight/audio.mjs';

class Destination {
  setup() {
    this.audioContext = {
      currentTime: 0,
      state: 'running',
      createGain: () => ({ disconnect() {} }),
      createBuffer: (_, frames, rate) => ({ duration: frames / rate, getChannelData: () => samples }),
      createBufferSource: () => ({
        playbackRate: {},
        start() {},
        connect() {},
        disconnect() {},
        stop() {
          stopped++;
        },
      }),
    };
  }
  setSource() {}
  getAudioContext() {
    return this.audioContext;
  }
  cleanup() {}
}
const samples = new Float32Array(240);
let stopped = 0,
  closed = 0;
const Player = audioOutput(Destination, 'audiosample');
const output = new Player();
output.setup({ sampleRate: 48000 });
const context = output.getAudioContext();
const sample = {
  numberOfChannels: 2,
  numberOfFrames: 240,
  sampleRate: 48000,
  copyTo() {},
  close() {
    closed++;
  },
};
const feed = () => {
  output.submitSample(sample);
  assert.ok(output.next - context.currentTime <= 0.090001);
  assert.ok(output.pending.length <= 20);
};
// 75 minutes with two slightly different clock rates and occasional batches.
for (let i = 0; i < 900000; i++) {
  context.currentTime += i < 450000 ? 0.004999 : 0.005001;
  feed();
}
assert.equal(stopped, 0);
assert.ok(output.next - context.currentTime < 0.06);
context.currentTime += 0.45;
for (let i = 0; i < 90; i++) feed();
assert.ok(stopped > 0);
for (let i = 1; i < output.pending.length; i++)
  assert.equal(output.pending[i].start, output.pending[i - 1].end);
context.state = 'suspended';
const before = output.next;
for (let i = 0; i < 500; i++) output.submitSample(sample);
assert.equal(output.next, before);
assert.equal(closed, 900590);
context.state = 'running';
context.currentTime += 1;
output.playPcm({ channelData: [samples, samples] });
assert.ok(output.next - context.currentTime < 0.05);
output.cleanup();
assert.equal(output.pending.length, 0);
console.log('PASS audio clock drift, burst recovery, suspend and PCM playback');
