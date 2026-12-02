import { Injectable, OnDestroy, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

@Injectable({
  providedIn: 'root'
})
export class ServicioAudioCiudad implements OnDestroy {
  private readonly platformId = inject(PLATFORM_ID);

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ruidoAmbienteGain: GainNode | null = null;
  private motorBaseOsc: OscillatorNode | null = null;
  private motorBaseGain: GainNode | null = null;

  private habilitado = true;
  private activo = false;
  private ultimoClaxonMs = 0;

  public estaHabilitado(): boolean {
    return this.habilitado;
  }

  public alternarHabilitado(): boolean {
    this.habilitado = !this.habilitado;
    if (this.habilitado) {
      void this.desbloquearYActualizar();
    } else if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
    }
    return this.habilitado;
  }

  public actualizarEstado(reproduciendo: boolean, velocidadFactor: number): void {
    if (!isPlatformBrowser(this.platformId)) return;

    this.activo = reproduciendo;
    if (!this.habilitado) {
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
      }
      return;
    }

    if (reproduciendo) {
      void this.desbloquearYActualizar(velocidadFactor);
    } else if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.1);
    }
  }

  public async desbloquearYActualizar(velocidadFactor = 1): Promise<void> {
    if (!isPlatformBrowser(this.platformId) || !this.habilitado) return;
    this.asegurarContexto();
    if (!this.ctx || !this.masterGain) return;

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    if (this.activo) {
      this.masterGain.gain.setTargetAtTime(0.45, this.ctx.currentTime, 0.1);
      if (this.motorBaseOsc) {
        const freq = 52 + Math.max(0.2, velocidadFactor) * 18;
        this.motorBaseOsc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.15);
      }
    }
  }

  /**
   * Pequeño claxon urbano ocasional (ej. cuando aparece el pregón del micro o hay flujo).
   */
  public reproducirClaxonLeve(): void {
    if (!isPlatformBrowser(this.platformId) || !this.habilitado || !this.activo) return;
    this.asegurarContexto();
    if (!this.ctx || !this.masterGain) return;

    const ahoraMs = performance.now();
    if (ahoraMs - this.ultimoClaxonMs < 5500) return;
    this.ultimoClaxonMs = ahoraMs;

    const disparar = (): void => {
      if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(415, now);
      osc2.frequency.setValueAtTime(520, now);

      const filtro = this.ctx.createBiquadFilter();
      filtro.type = 'lowpass';
      filtro.frequency.setValueAtTime(1450, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.025);
      gain.gain.setValueAtTime(0.15, now + 0.14);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

      osc1.connect(filtro);
      osc2.connect(filtro);
      filtro.connect(gain);
      gain.connect(this.masterGain);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.25);
      osc2.stop(now + 0.25);
    };

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().then(disparar);
    } else {
      disparar();
    }
  }

  public ngOnDestroy(): void {
    try {
      this.motorBaseOsc?.stop();
      void this.ctx?.close();
    } catch {
      // Ignorar errores al cerrar contexto de audio
    }
    this.ctx = null;
  }

  private asegurarContexto(): void {
    if (this.ctx) return;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(ctx.destination);

    // Rumor suave de ciudad (ruido rosa/blanco filtrado pasa-bajos)
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.96300 * b1 + white * 0.2965164;
      b2 = 0.57000 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.08;
    }

    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = buffer;
    noiseSource.loop = true;

    const filtroCiudad = ctx.createBiquadFilter();
    filtroCiudad.type = 'lowpass';
    filtroCiudad.frequency.value = 520;

    const ruidoGain = ctx.createGain();
    ruidoGain.gain.value = 0.65;

    noiseSource.connect(filtroCiudad);
    filtroCiudad.connect(ruidoGain);
    ruidoGain.connect(master);
    noiseSource.start();

    // Ronroneo grave de motores de fondo
    const motorOsc = ctx.createOscillator();
    motorOsc.type = 'triangle';
    motorOsc.frequency.value = 65;

    const motorFiltro = ctx.createBiquadFilter();
    motorFiltro.type = 'lowpass';
    motorFiltro.frequency.value = 180;

    const motorGain = ctx.createGain();
    motorGain.gain.value = 0.22;

    motorOsc.connect(motorFiltro);
    motorFiltro.connect(motorGain);
    motorGain.connect(master);
    motorOsc.start();

    this.ctx = ctx;
    this.masterGain = master;
    this.ruidoAmbienteGain = ruidoGain;
    this.motorBaseOsc = motorOsc;
    this.motorBaseGain = motorGain;
  }
}