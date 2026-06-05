/**
 * Procedural audio using the Web Audio API — no audio files required.
 * Each sound is synthesised on-the-fly from oscillators and gain envelopes.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;

  private getCtx(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
    }
    // Auto-resume if browser suspended the context (requires user gesture)
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }

  playJump(): void {
    this.tone(440, 660, 0.08, 0.12, 'sine');
  }

  playSwipe(): void {
    this.tone(220, 330, 0.04, 0.06, 'triangle');
  }

  playCoin(): void {
    this.tone(880, 1320, 0.1, 0.1, 'sine');
  }

  playHit(): void {
    this.noise(0.25, 0.15);
  }

  playGameOver(): void {
    // Descending chord
    const delays = [0, 0.15, 0.30, 0.50];
    const freqs  = [440, 370, 330, 220];
    delays.forEach((d, i) => {
      setTimeout(() => this.tone(freqs[i], freqs[i] * 0.5, 0.18, 0.4, 'sawtooth'), d * 1000);
    });
  }

  // ── Synthesis helpers ─────────────────────────────────────────────────────

  private tone(
    startFreq: number,
    endFreq:   number,
    volume:    number,
    duration:  number,
    type:      OscillatorType,
  ): void {
    try {
      const ctx = this.getCtx();
      const now = ctx.currentTime;

      const osc  = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.linearRampToValueAtTime(endFreq, now + duration);

      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + duration);
    } catch { /* ignore audio errors */ }
  }

  private noise(volume: number, duration: number): void {
    try {
      const ctx        = this.getCtx();
      const sampleRate = ctx.sampleRate;
      const frameCount = sampleRate * duration;
      const buffer     = ctx.createBuffer(1, frameCount, sampleRate);
      const data       = buffer.getChannelData(0);
      for (let i = 0; i < frameCount; i++) data[i] = (Math.random() * 2 - 1) * 0.5;

      const source = ctx.createBufferSource();
      const gain   = ctx.createGain();
      const now    = ctx.currentTime;

      source.buffer = buffer;
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      source.connect(gain);
      gain.connect(ctx.destination);
      source.start(now);
    } catch { /* ignore audio errors */ }
  }
}
