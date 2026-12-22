import type { LipSyncSample } from './types';

const SILENT_SAMPLE: LipSyncSample = { openness: 0, roundness: 0 };

/**
 * Lightweight Web Audio API analyzer that derives smoothed mouth openness from a
 * LiveKit MediaStreamTrack. Degrades gracefully to silence when audio APIs are
 * unavailable or blocked by autoplay policy.
 */
export class AudioLipSyncAnalyzer {
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private timeDomainData: Uint8Array<ArrayBuffer> | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;
  private attachedTrackId: string | null = null;
  private smoothedOpenness = 0;
  private smoothedRoundness = 0;
  private disposed = false;

  attachTrack(track?: MediaStreamTrack | null): void {
    if (this.disposed) return;

    const nextTrackId = track?.id ?? null;
    if (nextTrackId === this.attachedTrackId) {
      return;
    }

    this.detachTrack();

    if (!track || track.readyState === 'ended' || typeof window === 'undefined') {
      return;
    }

    const AudioContextCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) {
      return;
    }

    try {
      const ctx = this.audioContext ?? new AudioContextCtor();
      this.audioContext = ctx;

      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {
          // Ignore autoplay resume rejections; next user gesture will unblock.
        });
      }

      const stream = new MediaStream([track]);
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.55;

      source.connect(analyser);

      this.sourceNode = source;
      this.analyser = analyser;
      this.timeDomainData = new Uint8Array(new ArrayBuffer(analyser.fftSize));
      this.freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      this.attachedTrackId = track.id;
    } catch {
      this.detachTrack();
    }
  }

  sample(deltaSeconds: number): LipSyncSample {
    if (this.disposed || !this.analyser || !this.timeDomainData || !this.freqData) {
      return this.decay(deltaSeconds);
    }

    if (this.audioContext?.state === 'suspended') {
      return this.decay(deltaSeconds);
    }

    this.analyser.getByteTimeDomainData(this.timeDomainData);

    let sumSquares = 0;
    for (let i = 0; i < this.timeDomainData.length; i += 1) {
      const normalized = (this.timeDomainData[i] - 128) / 128;
      sumSquares += normalized * normalized;
    }
    const rms = Math.sqrt(sumSquares / this.timeDomainData.length);

    // Gate low background noise and scale typical speech RMS into [0, 1].
    const noiseFloor = 0.015;
    const rawOpenness = rms <= noiseFloor ? 0 : Math.min(1, (rms - noiseFloor) * 9.5);

    this.analyser.getByteFrequencyData(this.freqData);
    let lowEnergy = 0;
    let midEnergy = 0;
    const lowBins = Math.min(12, this.freqData.length);
    const midStart = lowBins;
    const midEnd = Math.min(36, this.freqData.length);

    for (let i = 0; i < lowBins; i += 1) {
      lowEnergy += this.freqData[i];
    }
    for (let i = midStart; i < midEnd; i += 1) {
      midEnergy += this.freqData[i];
    }

    const avgLow = lowBins > 0 ? lowEnergy / lowBins : 0;
    const avgMid = midEnd > midStart ? midEnergy / (midEnd - midStart) : 0;
    const rawRoundness =
      rawOpenness > 0.08 ? Math.min(1, Math.max(0, (avgLow - avgMid * 0.7) / 160)) : 0;

    const attack = 1 - Math.exp(-deltaSeconds * 22);
    const release = 1 - Math.exp(-deltaSeconds * 12);

    this.smoothedOpenness +=
      (rawOpenness - this.smoothedOpenness) *
      (rawOpenness > this.smoothedOpenness ? attack : release);
    this.smoothedRoundness +=
      (rawRoundness - this.smoothedRoundness) * Math.min(1, deltaSeconds * 10);

    if (rawOpenness === 0 && this.smoothedOpenness < 0.005) {
      this.smoothedOpenness = 0;
    }
    if (rawRoundness === 0 && this.smoothedRoundness < 0.005) {
      this.smoothedRoundness = 0;
    }

    return {
      openness: this.smoothedOpenness,
      roundness: this.smoothedRoundness,
    };
  }

  private decay(deltaSeconds: number): LipSyncSample {
    const damping = Math.exp(-deltaSeconds * 14);
    this.smoothedOpenness *= damping;
    this.smoothedRoundness *= damping;

    if (this.smoothedOpenness < 0.005) {
      this.smoothedOpenness = 0;
      this.smoothedRoundness = 0;
      return SILENT_SAMPLE;
    }

    return {
      openness: this.smoothedOpenness,
      roundness: this.smoothedRoundness,
    };
  }

  detachTrack(): void {
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Already disconnected.
      }
      this.sourceNode = null;
    }

    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        // Already disconnected.
      }
      this.analyser = null;
    }

    this.timeDomainData = null;
    this.freqData = null;
    this.attachedTrackId = null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.detachTrack();

    if (this.audioContext) {
      const ctx = this.audioContext;
      this.audioContext = null;
      void ctx.close().catch(() => {
        // Ignore close errors during teardown.
      });
    }
  }
}
