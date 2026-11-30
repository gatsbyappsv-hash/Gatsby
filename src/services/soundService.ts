/**
 * Sonidos retro opcionales sintetizados localmente con Web Audio API.
 * Apagados por defecto. No copia recursos de sonido externos.
 */

class RetroSoundService {
  private enabled = false;
  private ctx: AudioContext | null = null;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private tone(freq: number, durationMs: number, type: OscillatorType = 'square', gain = 0.04): void {
    if (!this.enabled || typeof window === 'undefined') {
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      const osc = this.ctx.createOscillator();
      const amp = this.ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      amp.gain.value = gain;
      osc.connect(amp);
      amp.connect(this.ctx.destination);
      const now = this.ctx.currentTime;
      osc.start(now);
      osc.stop(now + durationMs / 1000);
    } catch {
      // Ignorar errores de audio en entornos sin permiso
    }
  }

  playClick(): void {
    this.tone(880, 28, 'square', 0.025);
  }

  playSave(): void {
    this.tone(660, 50, 'triangle', 0.04);
    setTimeout(() => this.tone(990, 70, 'triangle', 0.04), 55);
  }

  playAlert(): void {
    this.tone(440, 80, 'square', 0.04);
    setTimeout(() => this.tone(330, 110, 'square', 0.04), 90);
  }
}

export const soundService = new RetroSoundService();
