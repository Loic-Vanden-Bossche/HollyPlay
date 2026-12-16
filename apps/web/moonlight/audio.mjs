// Embedded by compile.mjs in the pinned Moonlight client. Keep this factory
// self-contained. Both Opus decoders feed the same Web Audio clock and gain.
export function audioOutput(Base, type) {
  return class LiveAudio extends Base {
    static type = type;
    static pipeName = 'HollyPlayLiveAudio';
    pending = [];
    next = 0;
    trims = 0;

    setup(config) {
      super.setup(config);
      const context = this.getAudioContext();
      this.rate = config.sampleRate;
      this.node = context.createGain();
      this.setSource(this.node);
      this.implementationName = 'hollyplay_live_audio';
      this.onUserInteraction();
    }

    onUserInteraction() {
      const context = this.audioContext;
      if (context?.state === 'suspended' || context?.state === 'interrupted')
        void context.resume().catch(() => {});
    }

    submitSample(sample) {
      try {
        this.schedule(
          sample.numberOfChannels,
          sample.numberOfFrames,
          sample.sampleRate,
          (plane, planeIndex) => sample.copyTo(plane, { planeIndex, format: 'f32-planar' }),
        );
      } finally {
        sample.close();
      }
    }

    playPcm({ channelData }) {
      this.schedule(channelData.length, channelData[0].length, this.rate, (plane, index) =>
        plane.set(channelData[index]),
      );
    }

    schedule(channels, frames, rate, copy) {
      const context = this.audioContext;
      if (!context || context.state !== 'running') return;
      const now = context.currentTime;
      while (this.pending.length && this.pending[0].end <= now) this.pending.shift();
      // Refill after an underrun. A burst can then include audio the server
      // sent during the pause. Discard excess scheduled work, not new packets.
      if (this.next < now + 0.003) this.next = now + 0.04;
      if (this.next - now + frames / rate > 0.09) {
        while (this.pending.length && this.pending.at(-1).start >= now + 0.015) {
          const { source } = this.pending.pop();
          source.stop();
          source.disconnect();
        }
        this.next = this.pending.at(-1)?.end ?? now + 0.015;
        this.trims++;
      }
      const buffer = context.createBuffer(channels, frames, rate);
      for (let i = 0; i < channels; i++) copy(buffer.getChannelData(i), i);
      const source = context.createBufferSource();
      // Correct small differences between host and output clocks gradually.
      const lead = this.next - now;
      const speed = lead > 0.055 ? 1.005 : lead < 0.025 ? 0.995 : 1;
      source.playbackRate.value = speed;
      source.buffer = buffer;
      source.connect(this.node);
      source.onended = () => source.disconnect();
      const start = this.next;
      source.start(start);
      this.next = start + buffer.duration / speed;
      this.pending.push({ source, start, end: this.next });
    }

    cleanup() {
      this.pending.length = 0;
      this.node?.disconnect();
      super.cleanup();
    }
  };
}
