// Sound, synthesized live with WebAudio: an engine that follows the speed, a skid when
// the tyres let go, and beeps for the lights, the laps and the flag. No audio files.

export class Sound {
  constructor() {
    this.context = null;
    this.engineOsc = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.skidGain = null;
    this.muted = false;
  }

  /** Call from a user gesture: browsers only let audio start after one. */
  ensure() {
    if (this.context) {
      if (this.context.state === 'suspended') void this.context.resume();
      return;
    }
    try {
      const Ctor = window.AudioContext ?? window.webkitAudioContext;
      if (!Ctor) return;
      this.context = new Ctor();
      this.engineOsc = this.context.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc2 = this.context.createOscillator();
      this.engineOsc2.type = 'square';
      this.engineGain = this.context.createGain();
      this.engineGain.gain.value = 0;
      const filter = this.context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      this.engineOsc.connect(filter);
      this.engineOsc2.connect(filter);
      filter.connect(this.engineGain);
      this.engineGain.connect(this.context.destination);
      this.engineOsc.start();
      this.engineOsc2.start();
      // Skid: looped white noise through a band-pass, silent until a drift opens it.
      const length = this.context.sampleRate;
      const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
      const noise = this.context.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;
      const band = this.context.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 1100;
      band.Q.value = 1.2;
      this.skidGain = this.context.createGain();
      this.skidGain.gain.value = 0;
      noise.connect(band);
      band.connect(this.skidGain);
      this.skidGain.connect(this.context.destination);
      noise.start();
    } catch {
      this.context = null;
    }
  }

  /** Engine pitch follows speed; skid opens while drifting or scraping. */
  update(speed, topSpeed, drifting, scraping, racing) {
    if (!this.context || this.muted) {
      if (this.engineGain) this.engineGain.gain.value = 0;
      if (this.skidGain) this.skidGain.gain.value = 0;
      return;
    }
    const ratio = Math.max(0, Math.min(1, Math.abs(speed) / topSpeed));
    const t = this.context.currentTime;
    const freq = 55 + ratio * 165;
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(freq * 1.5 + 3, t, 0.05);
    this.engineGain.gain.setTargetAtTime(racing ? 0.05 + ratio * 0.05 : 0, t, 0.08);
    this.skidGain.gain.setTargetAtTime(drifting || scraping ? 0.07 : 0, t, 0.05);
  }

  /** One short beep: frequency in Hz, length in seconds. */
  beep(freq, seconds, when = 0) {
    if (!this.context || this.muted) return;
    try {
      const t = this.context.currentTime + when;
      const osc = this.context.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const gain = this.context.createGain();
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + seconds);
      osc.connect(gain);
      gain.connect(this.context.destination);
      osc.start(t);
      osc.stop(t + seconds + 0.02);
    } catch { /* a beep is never worth crashing over */ }
  }

  light() { this.beep(440, 0.12); }
  go() { this.beep(880, 0.3); }
  lap() { this.beep(660, 0.1); this.beep(990, 0.16, 0.1); }
  finish() { [523, 659, 784, 1047].forEach((f, i) => this.beep(f, 0.22, i * 0.13)); }
  scrape() { this.beep(180, 0.06); }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.update(0, 1, false, false, false);
    return this.muted;
  }
}
