// LUNARIA · Sonido sintetizado con Web Audio API (sin archivos externos)
export class AudioJuego {
  constructor(activado = true) {
    this.activado = activado;
    this.ctx = null;
    this.master = null;
    this.loopGain = null;
    this.loopFiltro = null;
    this.loopListo = false;
    this.limpiando = false;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.activado ? 0.7 : 0;
      this.master.connect(this.ctx.destination);

      // Bucle de aspiradora: ruido filtrado
      const len = Math.floor(this.ctx.sampleRate * 2);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.12 * white) / 1.12;
        data[i] = white * 0.55 + last * 2.2;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      this.loopFiltro = this.ctx.createBiquadFilter();
      this.loopFiltro.type = 'bandpass';
      this.loopFiltro.frequency.value = 640;
      this.loopFiltro.Q.value = 0.85;
      this.loopGain = this.ctx.createGain();
      this.loopGain.gain.value = 0;
      src.connect(this.loopFiltro);
      this.loopFiltro.connect(this.loopGain);
      this.loopGain.connect(this.master);
      src.start();
      this.loopListo = true;
    } catch {
      this.ctx = null;
    }
  }

  setActivado(v) {
    this.activado = Boolean(v);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.activado ? 0.7 : 0, this.ctx.currentTime, 0.04);
    }
  }

  setLimpiando(activo, intensidad = 0) {
    if (!this.ctx || !this.loopListo) return;
    if (activo === this.limpiando && !activo) return;
    this.limpiando = activo;
    const t = this.ctx.currentTime;
    this.loopGain.gain.setTargetAtTime(activo ? 0.075 + 0.045 * Math.min(1, intensidad) : 0, t, activo ? 0.035 : 0.07);
    if (activo) this.loopFiltro.frequency.setTargetAtTime(560 + 520 * Math.min(1, intensidad), t, 0.08);
  }

  tono(freq, dur = 0.15, tipo = 'sine', vol = 0.08, cuando = 0, deslizarA = null) {
    if (!this.ctx || !this.activado) return;
    try {
      const t0 = this.ctx.currentTime + cuando;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = tipo;
      osc.frequency.setValueAtTime(freq, t0);
      if (deslizarA) osc.frequency.exponentialRampToValueAtTime(Math.max(20, deslizarA), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch { /* nada */ }
  }

  ruido(dur = 0.3, vol = 0.08, freq = 900, cuando = 0) {
    if (!this.ctx || !this.activado) return;
    try {
      const t0 = this.ctx.currentTime + cuando;
      const len = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
      const g = this.ctx.createGain();
      g.gain.value = vol;
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t0);
    } catch { /* nada */ }
  }

  click() { this.tono(660, 0.05, 'sine', 0.045); }
  abrir() { this.tono(440, 0.08, 'sine', 0.05); this.tono(660, 0.1, 'sine', 0.04, 0.05); }
  cerrar() { this.tono(520, 0.07, 'sine', 0.04); this.tono(360, 0.09, 'sine', 0.035, 0.04); }
  error() { this.tono(190, 0.12, 'square', 0.035, 0, 130); }
  critico() { this.tono(880, 0.1, 'triangle', 0.065); this.tono(1320, 0.16, 'sine', 0.055, 0.05); this.tono(1760, 0.2, 'sine', 0.035, 0.1); }
  mejora() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tono(f, 0.2, 'triangle', 0.075, i * 0.07));
    this.tono(1568, 0.3, 'sine', 0.04, 0.28);
  }
  logro() { this.tono(783.99, 0.16, 'triangle', 0.07); this.tono(1046.5, 0.22, 'triangle', 0.075, 0.1); this.tono(1318.5, 0.34, 'sine', 0.06, 0.2); }
  evento() { this.tono(220, 0.22, 'sawtooth', 0.035, 0, 160); this.tono(180, 0.25, 'sawtooth', 0.035, 0.18, 120); }
  golpeJefe() { this.tono(110, 0.12, 'sine', 0.07, 0, 70); this.ruido(0.12, 0.035, 380); }
  muereJefe() {
    this.tono(160, 1.1, 'sawtooth', 0.075, 0, 38);
    this.ruido(1.2, 0.1, 260);
    [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tono(f, 0.32, 'triangle', 0.065, 0.65 + i * 0.1));
  }
  completado() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => this.tono(f, 0.38, 'triangle', 0.075, i * 0.12));
    this.tono(261.63, 0.9, 'sine', 0.05, 0.1);
    this.ruido(0.5, 0.035, 2400, 0.5);
  }
  entra() { this.tono(440, 0.12, 'sine', 0.055); this.tono(660, 0.16, 'sine', 0.055, 0.1); }
  blob() { this.tono(300, 0.16, 'triangle', 0.07, 0, 520); this.tono(700, 0.18, 'sine', 0.045, 0.1); }
}
