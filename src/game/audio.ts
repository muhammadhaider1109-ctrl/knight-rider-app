// Physical-modeling procedural Web Audio API sound engine for Knight Rider K.I.T.T.:
// - Custom V8 combustion impulse-train buffers + exhaust pipe resonance + soft saturation
// - Upshift ignition-cut brap & lift-off overrun crackles
// - Classic subtle K.I.T.T. scanner sweep sound
// - Turbine jet roar & rocket blast for Turbo Boost
// - Two-stage door latch thunk, action whoosh, footsteps, and landing thud
// - Real spoken K.I.T.T. dialogue via Web Speech API (graceful fallback if unavailable)

function makeSoftClipCurve(drive: number): Float32Array<ArrayBuffer> {
  const n = 512;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = x < 0 ? Math.tanh(x * drive * 0.85) : Math.tanh(x * drive * 1.15);
  }
  return curve;
}

function createCombustionBuffer(ctx: AudioContext, baseCycles: number, bankDetuneFactor: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const baseRevHz = 12;
  const len = Math.round(sr / (baseRevHz / baseCycles));
  const buf = ctx.createBuffer(1, len, sr);
  const data = buf.getChannelData(0);

  const jitter = [1.0, 0.84, 1.08, 0.91, 1.04, 0.87, 1.12, 0.94];
  const cylinders = 8;
  const samplesPerCycle = len / baseCycles;

  let prev = 0;
  for (let i = 0; i < len; i++) {
    const cycPos = ((i / samplesPerCycle) * cylinders * bankDetuneFactor) % cylinders;
    const cylIdx = Math.floor(cycPos) % cylinders;
    const phase = cycPos - Math.floor(cycPos);

    const amp = jitter[cylIdx];
    const attack = 1 - Math.exp(-phase * 26);
    const decay = Math.exp(-phase * 4.4);
    const pulse = attack * decay * amp;
    const bounce = Math.sin(phase * Math.PI * 3.0) * Math.exp(-phase * 7.5) * 0.28 * amp;
    const grit = (Math.random() * 2 - 1) * 0.045 * decay;

    const raw = (pulse + bounce + grit) * 0.92;
    const filtered = raw - prev * 0.22;
    prev = raw;
    data[i] = filtered;
  }

  let mean = 0;
  let maxAbs = 0.001;
  for (let i = 0; i < len; i++) mean += data[i];
  mean /= len;
  for (let i = 0; i < len; i++) {
    data[i] -= mean;
    const a = Math.abs(data[i]);
    if (a > maxAbs) maxAbs = a;
  }
  for (let i = 0; i < len; i++) data[i] /= maxAbs;
  return buf;
}

function createNoiseBuffer(ctx: AudioContext, pink: boolean): AudioBuffer {
  const len = ctx.sampleRate * 3;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  if (!pink) {
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.095;
    b6 = white * 0.115926;
  }
  return buf;
}

export class CityAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  private engSrcA: AudioBufferSourceNode | null = null;
  private engSrcB: AudioBufferSourceNode | null = null;
  private lopeGain: GainNode | null = null;
  private lowGain: GainNode | null = null;
  private lowFilter: BiquadFilterNode | null = null;
  private midGain: GainNode | null = null;
  private midFilter: BiquadFilterNode | null = null;
  private snarlGain: GainNode | null = null;
  private snarlFilter: BiquadFilterNode | null = null;
  private intakeGain: GainNode | null = null;
  private intakeFilter: BiquadFilterNode | null = null;
  private engMasterGain: GainNode | null = null;

  // Iconic Knight 2000 jet-turbine layer (dual harmonic spool + resonant air hiss + subtle scanner hum)
  private turbineOsc: OscillatorNode | null = null;
  private turbineHarmOsc: OscillatorNode | null = null;
  private turbineGain: GainNode | null = null;
  private turbineJetGain: GainNode | null = null;
  private turbineJetFilter: BiquadFilterNode | null = null;
  private scannerHumOsc: OscillatorNode | null = null;
  private scannerHumOsc2: OscillatorNode | null = null;
  private scannerHumFilter: BiquadFilterNode | null = null;
  private scannerHumGain: GainNode | null = null;
  private scannerHumLfo: OscillatorNode | null = null;
  private scannerPitchLfo: OscillatorNode | null = null;

  private roadGain: GainNode | null = null;
  private roadFilter: BiquadFilterNode | null = null;
  private driftGainA: GainNode | null = null;
  private driftFilterA: BiquadFilterNode | null = null;
  private driftGainB: GainNode | null = null;
  private driftFilterB: BiquadFilterNode | null = null;
  private ambientGain: GainNode | null = null;

  private pinkNoise: AudioBuffer | null = null;
  private whiteNoise: AudioBuffer | null = null;

  private unlocked = false;
  private muted = false;
  private stepAccum = 0;

  private smoothRpm = 0.08;
  private prevThrottle = 0;
  private prevGear = 'N';
  private shiftCutTimer = 0;
  private burbleTimer = 0;
  private burblePopAccum = 0;

  // K.I.T.T. speech synthesis state
  private kittSpeaking = false;
  private kittSubtitle: string | null = null;
  private kittSubtitleTimer = 0;
  private lastLineTime = new Map<string, number>();
  private cachedVoices: SpeechSynthesisVoice[] = [];

  unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.48;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 18;
      comp.ratio.value = 4.5;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;
      master.connect(comp);
      comp.connect(ctx.destination);
      this.masterGain = master;

      const pink = createNoiseBuffer(ctx, true);
      const white = createNoiseBuffer(ctx, false);
      this.pinkNoise = pink;
      this.whiteNoise = white;

      // --- Sculpted Dual-Bank V8 Combustion Engine ---
      const bufA = createCombustionBuffer(ctx, 12, 1.0);
      const bufB = createCombustionBuffer(ctx, 12, 1.0);

      const srcA = ctx.createBufferSource();
      srcA.buffer = bufA;
      srcA.loop = true;
      srcA.playbackRate.value = 0.58;

      const srcB = ctx.createBufferSource();
      srcB.buffer = bufB;
      srcB.loop = true;
      srcB.playbackRate.value = 0.585;

      const shaper = ctx.createWaveShaper();
      shaper.curve = makeSoftClipCurve(2.4);
      shaper.oversample = '2x';

      const pipeDelay = ctx.createDelay(0.02);
      pipeDelay.delayTime.value = 0.0037;
      const pipeFb = ctx.createGain();
      pipeFb.gain.value = 0.24;
      const pipeLP = ctx.createBiquadFilter();
      pipeLP.type = 'lowpass';
      pipeLP.frequency.value = 2600;
      pipeDelay.connect(pipeLP);
      pipeLP.connect(pipeFb);
      pipeFb.connect(pipeDelay);

      const lowFilter = ctx.createBiquadFilter();
      lowFilter.type = 'lowpass';
      lowFilter.frequency.value = 180;
      lowFilter.Q.value = 1.2;
      const lowGain = ctx.createGain();
      lowGain.gain.value = 0.58;

      const midFilter = ctx.createBiquadFilter();
      midFilter.type = 'bandpass';
      midFilter.frequency.value = 440;
      midFilter.Q.value = 1.5;
      const midGain = ctx.createGain();
      midGain.gain.value = 0.24;

      const snarlFilter = ctx.createBiquadFilter();
      snarlFilter.type = 'bandpass';
      snarlFilter.frequency.value = 1150;
      snarlFilter.Q.value = 1.8;
      const snarlGain = ctx.createGain();
      snarlGain.gain.value = 0.0;

      const lopeOsc = ctx.createOscillator();
      lopeOsc.type = 'sine';
      lopeOsc.frequency.value = 7.2;
      const lopeGain = ctx.createGain();
      lopeGain.gain.value = 0.0;

      const engBus = ctx.createGain();
      engBus.gain.value = 0.0;

      srcA.connect(lowFilter);
      srcA.connect(midFilter);
      srcB.connect(snarlFilter);
      srcB.connect(midFilter);

      lowFilter.connect(lowGain);
      midFilter.connect(midGain);
      snarlFilter.connect(snarlGain);

      lowGain.connect(shaper);
      midGain.connect(shaper);
      snarlGain.connect(shaper);

      shaper.connect(engBus);
      shaper.connect(pipeDelay);
      pipeDelay.connect(engBus);

      lopeOsc.connect(lopeGain);
      lopeGain.connect(engBus.gain);

      engBus.connect(master);

      // Authentic Knight 2000 dual-harmonic turbine whine + resonant jet air rush!
      const turbineOsc = ctx.createOscillator();
      turbineOsc.type = 'sine';
      turbineOsc.frequency.value = 520;
      const turbineHarmOsc = ctx.createOscillator();
      turbineHarmOsc.type = 'triangle';
      turbineHarmOsc.frequency.value = 1040;
      const turbineHarmSubGain = ctx.createGain();
      turbineHarmSubGain.gain.value = 0.28;
      const turbineFilter = ctx.createBiquadFilter();
      turbineFilter.type = 'bandpass';
      turbineFilter.frequency.value = 1400;
      turbineFilter.Q.value = 1.6;
      const turbineGain = ctx.createGain();
      turbineGain.gain.value = 0;
      turbineOsc.connect(turbineFilter);
      turbineHarmOsc.connect(turbineHarmSubGain);
      turbineHarmSubGain.connect(turbineFilter);
      turbineFilter.connect(turbineGain);
      turbineGain.connect(master);

      // Sweeping jet turbine intake air rush (distinctive TV-show whoosh!)
      const turbineJetSrc = ctx.createBufferSource();
      turbineJetSrc.buffer = white;
      turbineJetSrc.loop = true;
      const turbineJetFilter = ctx.createBiquadFilter();
      turbineJetFilter.type = 'bandpass';
      turbineJetFilter.frequency.value = 1250;
      turbineJetFilter.Q.value = 3.2;
      const turbineJetGain = ctx.createGain();
      turbineJetGain.gain.value = 0;
      turbineJetSrc.connect(turbineJetFilter);
      turbineJetFilter.connect(turbineJetGain);
      turbineJetGain.connect(master);

      // Authentic K.I.T.T. Anamorphic Equalizer Scanner "WOO-WOO" voice (dual detuned saw + resonant formant filter + metallic delay echo!)
      const scannerHumOsc = ctx.createOscillator();
      scannerHumOsc.type = 'sawtooth';
      scannerHumOsc.frequency.value = 114;
      const scannerHumOsc2 = ctx.createOscillator();
      scannerHumOsc2.type = 'sawtooth';
      scannerHumOsc2.frequency.value = 115.6; // subtle metallic phasing chorus!
      const scannerHumFilter = ctx.createBiquadFilter();
      scannerHumFilter.type = 'bandpass';
      scannerHumFilter.frequency.value = 720;
      scannerHumFilter.Q.value = 7.2;

      const scannerEcho = ctx.createDelay(0.25);
      scannerEcho.delayTime.value = 0.082;
      const scannerEchoFb = ctx.createGain();
      scannerEchoFb.gain.value = 0.34;
      const scannerEchoLP = ctx.createBiquadFilter();
      scannerEchoLP.type = 'lowpass';
      scannerEchoLP.frequency.value = 2100;
      scannerEcho.connect(scannerEchoLP);
      scannerEchoLP.connect(scannerEchoFb);
      scannerEchoFb.connect(scannerEcho);

      const scannerHumLfo = ctx.createOscillator();
      scannerHumLfo.type = 'sine';
      scannerHumLfo.frequency.value = 1.08;
      const scannerHumLfoGain = ctx.createGain();
      scannerHumLfoGain.gain.value = 540;
      scannerHumLfo.connect(scannerHumLfoGain);
      scannerHumLfoGain.connect(scannerHumFilter.frequency);

      // Subtle synchronized pitch bend so each sweep sounds like the TV-show "WOO-WOO"
      const scannerPitchLfo = ctx.createOscillator();
      scannerPitchLfo.type = 'sine';
      scannerPitchLfo.frequency.value = 1.08;
      const scannerPitchGain = ctx.createGain();
      scannerPitchGain.gain.value = 24;
      scannerPitchLfo.connect(scannerPitchGain);
      scannerPitchGain.connect(scannerHumOsc.frequency);
      scannerPitchGain.connect(scannerHumOsc2.frequency);

      const scannerHumGain = ctx.createGain();
      scannerHumGain.gain.value = 0;
      scannerHumOsc.connect(scannerHumFilter);
      scannerHumOsc2.connect(scannerHumFilter);
      scannerHumFilter.connect(scannerHumGain);
      scannerHumFilter.connect(scannerEcho);
      scannerEcho.connect(scannerHumGain);
      scannerHumGain.connect(master);

      // Intake air rush
      const intakeSrc = ctx.createBufferSource();
      intakeSrc.buffer = pink;
      intakeSrc.loop = true;
      const intakeFilter = ctx.createBiquadFilter();
      intakeFilter.type = 'bandpass';
      intakeFilter.frequency.value = 950;
      intakeFilter.Q.value = 0.9;
      const intakeGain = ctx.createGain();
      intakeGain.gain.value = 0;
      intakeSrc.connect(intakeFilter);
      intakeFilter.connect(intakeGain);
      intakeGain.connect(master);

      // Road roll & wind rush
      const roadSrc = ctx.createBufferSource();
      roadSrc.buffer = pink;
      roadSrc.loop = true;
      const roadFilter = ctx.createBiquadFilter();
      roadFilter.type = 'lowpass';
      roadFilter.frequency.value = 420;
      const roadGain = ctx.createGain();
      roadGain.gain.value = 0;
      roadSrc.connect(roadFilter);
      roadFilter.connect(roadGain);
      roadGain.connect(master);

      // Wet-asphalt rubber drift scrub
      const driftSrcA = ctx.createBufferSource();
      driftSrcA.buffer = pink;
      driftSrcA.loop = true;
      const driftFilterA = ctx.createBiquadFilter();
      driftFilterA.type = 'bandpass';
      driftFilterA.frequency.value = 820;
      driftFilterA.Q.value = 2.4;
      const driftGainA = ctx.createGain();
      driftGainA.gain.value = 0;
      driftSrcA.connect(driftFilterA);
      driftFilterA.connect(driftGainA);
      driftGainA.connect(master);

      const driftSrcB = ctx.createBufferSource();
      driftSrcB.buffer = white;
      driftSrcB.loop = true;
      const driftFilterB = ctx.createBiquadFilter();
      driftFilterB.type = 'bandpass';
      driftFilterB.frequency.value = 1850;
      driftFilterB.Q.value = 2.9;
      const driftGainB = ctx.createGain();
      driftGainB.gain.value = 0;
      driftSrcB.connect(driftFilterB);
      driftFilterB.connect(driftGainB);
      driftGainB.connect(master);

      // Ambient city bed
      const ambSrc = ctx.createBufferSource();
      ambSrc.buffer = pink;
      ambSrc.loop = true;
      const ambFilter = ctx.createBiquadFilter();
      ambFilter.type = 'lowpass';
      ambFilter.frequency.value = 210;
      const ambGain = ctx.createGain();
      ambGain.gain.value = 0.08;
      ambSrc.connect(ambFilter);
      ambFilter.connect(ambGain);
      ambGain.connect(master);

      srcA.start();
      srcB.start();
      lopeOsc.start();
      turbineOsc.start();
      turbineHarmOsc.start();
      turbineJetSrc.start();
      scannerHumOsc.start();
      scannerHumOsc2.start();
      scannerHumLfo.start();
      scannerPitchLfo.start();
      intakeSrc.start();
      roadSrc.start();
      driftSrcA.start();
      driftSrcB.start();
      ambSrc.start();

      this.engSrcA = srcA;
      this.engSrcB = srcB;
      this.lopeGain = lopeGain;
      this.lowGain = lowGain;
      this.lowFilter = lowFilter;
      this.midGain = midGain;
      this.midFilter = midFilter;
      this.snarlGain = snarlGain;
      this.snarlFilter = snarlFilter;
      this.engMasterGain = engBus;
      this.turbineOsc = turbineOsc;
      this.turbineHarmOsc = turbineHarmOsc;
      this.turbineGain = turbineGain;
      this.turbineJetGain = turbineJetGain;
      this.turbineJetFilter = turbineJetFilter;
      this.scannerHumOsc = scannerHumOsc;
      this.scannerHumOsc2 = scannerHumOsc2;
      this.scannerHumFilter = scannerHumFilter;
      this.scannerHumGain = scannerHumGain;
      this.scannerHumLfo = scannerHumLfo;
      this.scannerPitchLfo = scannerPitchLfo;
      this.intakeGain = intakeGain;
      this.intakeFilter = intakeFilter;
      this.roadGain = roadGain;
      this.roadFilter = roadFilter;
      this.driftGainA = driftGainA;
      this.driftFilterA = driftFilterA;
      this.driftGainB = driftGainB;
      this.driftFilterB = driftFilterB;
      this.ambientGain = ambGain;

      // Warm up Web Speech voices list early for authentic K.I.T.T. timbre
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const loadVoices = () => {
          this.cachedVoices = window.speechSynthesis.getVoices();
        };
        loadVoices();
        window.speechSynthesis.onvoiceschanged = loadVoices;
      }

      this.unlocked = true;
    } catch {
      // Web Audio blocked
    }
  }

  setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.48, this.ctx.currentTime, 0.04);
    }
    if (mute && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      this.kittSpeaking = false;
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  getKittVoiceState(): { speaking: boolean; subtitle: string | null } {
    return { speaking: this.kittSpeaking, subtitle: this.kittSubtitle };
  }

  private pickBestKittVoice(synth: SpeechSynthesis): SpeechSynthesisVoice | null {
    const voices = this.cachedVoices.length > 0 ? this.cachedVoices : synth.getVoices();
    if (!voices.length) return null;

    // Score voices to pick the smoothest, refined mid-deep male timbre closest to William Daniels' K.I.T.T.
    let best: SpeechSynthesisVoice | null = null;
    let bestScore = -1;
    for (const v of voices) {
      const id = `${v.name} ${v.lang}`;
      if (!/en/i.test(v.lang)) continue;
      let score = 0;
      if (/Daniel/i.test(v.name)) score += 100; // macOS/iOS Daniel is iconic for K.I.T.T.
      if (/Google UK English Male/i.test(v.name)) score += 92;
      if (/Microsoft George|Microsoft Ryan|Microsoft Libby|Arthur|Oliver/i.test(v.name)) score += 84;
      if (/en-GB/i.test(v.lang)) score += 45;
      if (/Aaron|Matthew|Guy|Brian|Davis|Alex|Fred/i.test(v.name)) score += 52;
      if (/Neural|Natural|Premium|Enhanced|Wavenet/i.test(v.name)) score += 36;
      if (/en-US/i.test(v.lang)) score += 20;
      if (/Female|Samantha|Victoria|Karen|Moira|Tessa|Zira|Susan/i.test(v.name)) score -= 45;
      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best;
  }

  // Crisp 2-tone Knight 2000 Voice Box activation beep right before K.I.T.T. speaks
  private playVoiceBoxCue(isEnd = false): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = isEnd ? [660, 440] : [520, 780];
    freqs.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + idx * 0.045;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.06, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.048);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.055);
    });
  }

  // Real spoken K.I.T.T. line via Web Speech API + synced subtitle & iconic scanner chime
  speakKitt(text: string, tag: string, cooldownSec = 4.5): void {
    const nowMs = performance.now();
    const last = this.lastLineTime.get(tag) ?? -99999;
    if (nowMs - last < cooldownSec * 1000) return;
    this.lastLineTime.set(tag, nowMs);

    this.kittSubtitle = text;
    this.kittSubtitleTimer = Math.max(2.6, Math.min(5.2, text.length * 0.068));
    this.kittSpeaking = true;

    this.playScannerWhoosh();
    this.playVoiceBoxCue(false);

    if (this.muted || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }

    try {
      const synth = window.speechSynthesis;
      synth.cancel();

      const utter = new SpeechSynthesisUtterance(text);
      // Refined articulated Knight 2000 cadence
      utter.rate = 0.94;
      utter.pitch = 0.88;
      utter.volume = 0.96;

      const preferred = this.pickBestKittVoice(synth);
      if (preferred) utter.voice = preferred;

      utter.onstart = () => {
        this.kittSpeaking = true;
      };
      utter.onend = () => {
        this.kittSpeaking = false;
        this.kittSubtitleTimer = Math.min(this.kittSubtitleTimer, 0.95);
        this.playVoiceBoxCue(true);
      };
      utter.onerror = () => {
        this.kittSpeaking = false;
      };

      synth.speak(utter);
    } catch {
      // Fallback: subtitle + voice modulator still animate cleanly
    }
  }

  update(
    dt: number,
    playing: boolean,
    inCar: boolean,
    rpmRatio: number,
    throttle: number,
    driftIntensity: number,
    onFootSpeed: number,
    gear = 'N',
    carSpeedKmh = 0,
    turboActive = false,
    spmMode = false,
    isKitt = true,
    scanMode = false,
  ): void {
    // Tick K.I.T.T. subtitle timer even if audio graph isn't unlocked yet
    if (this.kittSubtitleTimer > 0) {
      this.kittSubtitleTimer -= dt;
      if (this.kittSubtitleTimer <= 0) {
        this.kittSubtitle = null;
        this.kittSpeaking = false;
      }
    }

    if (
      !this.unlocked ||
      !this.ctx ||
      !this.engSrcA ||
      !this.engSrcB ||
      !this.engMasterGain ||
      !this.lowFilter ||
      !this.lowGain ||
      !this.midFilter ||
      !this.midGain ||
      !this.snarlFilter ||
      !this.snarlGain ||
      !this.lopeGain ||
      !this.turbineOsc ||
      !this.turbineHarmOsc ||
      !this.turbineGain ||
      !this.turbineJetGain ||
      !this.turbineJetFilter ||
      !this.scannerHumGain ||
      !this.scannerHumLfo ||
      !this.scannerPitchLfo ||
      !this.intakeGain ||
      !this.intakeFilter ||
      !this.roadGain ||
      !this.roadFilter ||
      !this.driftGainA ||
      !this.driftFilterA ||
      !this.driftGainB ||
      !this.driftFilterB ||
      !this.ambientGain
    ) {
      return;
    }

    const now = this.ctx.currentTime;

    if (!playing) {
      this.engMasterGain.gain.setTargetAtTime(0, now, 0.16);
      this.turbineGain.gain.setTargetAtTime(0, now, 0.12);
      this.turbineJetGain.gain.setTargetAtTime(0, now, 0.12);
      this.scannerHumGain.gain.setTargetAtTime(0, now, 0.12);
      this.intakeGain.gain.setTargetAtTime(0, now, 0.12);
      this.roadGain.gain.setTargetAtTime(0, now, 0.12);
      this.driftGainA.gain.setTargetAtTime(0, now, 0.06);
      this.driftGainB.gain.setTargetAtTime(0, now, 0.06);
      this.ambientGain.gain.setTargetAtTime(0.06, now, 0.25);
      return;
    }

    this.ambientGain.gain.setTargetAtTime(inCar ? 0.055 : 0.16, now, 0.22);

    if (inCar) {
      const rpmRate = rpmRatio > this.smoothRpm ? 9.5 : 4.2;
      this.smoothRpm += (rpmRatio - this.smoothRpm) * Math.min(1, dt * rpmRate);
      const r = Math.max(0, Math.min(1, this.smoothRpm));

      const prevGNum = parseInt(this.prevGear, 10);
      const currGNum = parseInt(gear, 10);
      if (!Number.isNaN(prevGNum) && !Number.isNaN(currGNum) && currGNum > prevGNum && carSpeedKmh > 18) {
        this.shiftCutTimer = 0.095;
        this.playExhaustPop(0.85, 190 + currGNum * 28);
      }

      if (this.prevThrottle > 0.5 && throttle < 0.1 && r > 0.48 && carSpeedKmh > 25) {
        this.burbleTimer = 0.72 + Math.random() * 0.35;
        this.burblePopAccum = 0.04;
      }
      this.prevThrottle = throttle;
      this.prevGear = gear;

      let cutMul = 1.0;
      if (this.shiftCutTimer > 0) {
        this.shiftCutTimer -= dt;
        cutMul = 0.26;
      }

      if (this.burbleTimer > 0) {
        this.burbleTimer -= dt;
        this.burblePopAccum -= dt;
        if (this.burblePopAccum <= 0) {
          this.burblePopAccum = 0.075 + Math.random() * 0.095;
          this.playExhaustPop(0.32 + Math.random() * 0.35, 140 + Math.random() * 190);
        }
      }

      const rate = 0.58 + Math.pow(r, 1.12) * 3.07 + (turboActive ? 0.55 : 0);
      this.engSrcA.playbackRate.setTargetAtTime(rate, now, 0.032);
      this.engSrcB.playbackRate.setTargetAtTime(rate * 1.008, now, 0.035);

      const idleFactor = Math.max(0, 1 - r * 3.4);
      this.lopeGain.gain.setTargetAtTime(idleFactor * 0.095, now, 0.08);

      this.lowFilter.frequency.setTargetAtTime(145 + r * 285 + throttle * 125, now, 0.04);
      this.lowGain.gain.setTargetAtTime(0.58 + throttle * 0.25, now, 0.05);

      this.midFilter.frequency.setTargetAtTime(340 + r * 720 + throttle * 220, now, 0.04);
      this.midGain.gain.setTargetAtTime(0.22 + throttle * 0.44 + r * 0.14, now, 0.05);

      const snarlAmt = Math.max(0, (r - 0.36) / 0.64);
      this.snarlFilter.frequency.setTargetAtTime(980 + r * 1450, now, 0.04);
      this.snarlGain.gain.setTargetAtTime(snarlAmt * (0.14 + throttle * 0.28), now, 0.04);

      // Duck engine slightly when K.I.T.T. is speaking so dialogue stays crystal clear!
      const voiceDuck = this.kittSpeaking ? 0.55 : 1.0;
      const overallVol = (0.20 + throttle * 0.20 + r * 0.15) * cutMul * voiceDuck;
      this.engMasterGain.gain.setTargetAtTime(overallVol, now, 0.04);

      // Authentic K.I.T.T. dual-harmonic jet turbine spool + resonant air hiss + scanner hum!
      const speedNorm = Math.min(1, carSpeedKmh / 195);
      const turbineBase = isKitt ? 540 + speedNorm * 1350 + r * 380 + (spmMode ? 480 : 0) + (turboActive ? 780 : 0) : 280;
      this.turbineOsc.frequency.setTargetAtTime(turbineBase, now, 0.055);
      this.turbineHarmOsc.frequency.setTargetAtTime(turbineBase * 2.02, now, 0.055);
      const turbineVol = isKitt
        ? (0.018 + speedNorm * 0.082 + throttle * 0.025 + (spmMode ? 0.052 : 0) + (turboActive ? 0.125 : 0)) * voiceDuck
        : 0;
      this.turbineGain.gain.setTargetAtTime(turbineVol, now, 0.05);

      const jetFreq = 900 + speedNorm * 2100 + (spmMode ? 750 : 0) + (turboActive ? 980 : 0);
      this.turbineJetFilter.frequency.setTargetAtTime(jetFreq, now, 0.055);
      const jetVol = isKitt
        ? (0.012 + speedNorm * 0.075 + throttle * 0.032 + (spmMode ? 0.058 : 0) + (turboActive ? 0.165 : 0)) * voiceDuck
        : 0;
      this.turbineJetGain.gain.setTargetAtTime(jetVol, now, 0.05);

      const sweepFreq = scanMode ? 1.85 : turboActive || spmMode ? 2.4 : 1.08;
      this.scannerHumLfo.frequency.setTargetAtTime(sweepFreq, now, 0.08);
      this.scannerPitchLfo.frequency.setTargetAtTime(sweepFreq, now, 0.08);
      const scanHumVol = isKitt
        ? (scanMode ? 0.145 : carSpeedKmh < 28 ? 0.026 : 0.012) * voiceDuck
        : 0;
      this.scannerHumGain.gain.setTargetAtTime(scanHumVol, now, 0.06);

      const intakeVol = (throttle * (0.04 + r * 0.11) + (turboActive ? 0.16 : 0)) * voiceDuck;
      this.intakeFilter.frequency.setTargetAtTime(650 + r * 1950 + (turboActive ? 800 : 0), now, 0.05);
      this.intakeGain.gain.setTargetAtTime(intakeVol, now, 0.05);

      this.roadFilter.frequency.setTargetAtTime(240 + speedNorm * 950, now, 0.08);
      this.roadGain.gain.setTargetAtTime(speedNorm * 0.20 * voiceDuck, now, 0.08);

      const d = Math.max(0, Math.min(1, driftIntensity));
      this.driftFilterA.frequency.setTargetAtTime(760 + d * 280, now, 0.04);
      this.driftGainA.gain.setTargetAtTime(d * 0.18 * voiceDuck, now, 0.035);
      this.driftFilterB.frequency.setTargetAtTime(1650 + d * 680, now, 0.04);
      this.driftGainB.gain.setTargetAtTime(d * 0.095 * voiceDuck, now, 0.035);
    } else {
      this.engSrcA.playbackRate.setTargetAtTime(0.95, now, 0.2);
      this.engSrcB.playbackRate.setTargetAtTime(0.956, now, 0.2);
      this.lopeGain.gain.setTargetAtTime(0.02, now, 0.2);
      this.engMasterGain.gain.setTargetAtTime(0.05, now, 0.25);
      this.turbineGain.gain.setTargetAtTime(0.014, now, 0.2);
      this.turbineJetGain.gain.setTargetAtTime(0.006, now, 0.2);
      const footSweep = scanMode ? 1.85 : 1.08;
      this.scannerHumLfo.frequency.setTargetAtTime(footSweep, now, 0.08);
      this.scannerPitchLfo.frequency.setTargetAtTime(footSweep, now, 0.08);
      this.scannerHumGain.gain.setTargetAtTime(scanMode ? 0.115 : 0.016, now, 0.08);
      this.intakeGain.gain.setTargetAtTime(0, now, 0.1);
      this.roadGain.gain.setTargetAtTime(0, now, 0.1);
      this.driftGainA.gain.setTargetAtTime(0, now, 0.06);
      this.driftGainB.gain.setTargetAtTime(0, now, 0.06);

      if (onFootSpeed > 0.8) {
        const strideInterval = onFootSpeed > 6.2 ? 0.29 : 0.44;
        this.stepAccum += dt;
        if (this.stepAccum >= strideInterval) {
          this.stepAccum = 0;
          this.playFootstep();
        }
      } else {
        this.stepAccum = 0.2;
      }
    }
  }

  // Classic Knight Rider red scanner sweep swoosh
  playScannerWhoosh(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.34);

    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(520, now);
    filt.frequency.exponentialRampToValueAtTime(1680, now + 0.14);
    filt.frequency.exponentialRampToValueAtTime(480, now + 0.34);
    filt.Q.value = 3.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

    osc.connect(filt);
    filt.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  // Crisp Knight 2000 target-lock sonar ping when scanner detects a vehicle
  playScanLockPing(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = [980, 1480];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + idx * 0.065;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.15);
    });
  }

  // Massive Turbo Boost jet ignition blast
  playTurboBoostBlast(): void {
    if (!this.ctx || !this.masterGain || !this.pinkNoise) return;
    const now = this.ctx.currentTime;

    // Low jet ignition boom
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(155, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.45);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.38, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.5);

    // Sweeping rocket whoosh
    const ns = this.ctx.createBufferSource();
    ns.buffer = this.pinkNoise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(320, now);
    f.frequency.exponentialRampToValueAtTime(1850, now + 0.25);
    f.frequency.exponentialRampToValueAtTime(520, now + 0.95);
    f.Q.value = 0.85;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.45, now + 0.05);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
    ns.connect(f);
    f.connect(ng);
    ng.connect(this.masterGain);
    ns.start(now, Math.random(), 1.05);
  }

  // Classic Knight Rider front pulse laser zap + high-energy crackle
  playLaserBeam(): void {
    if (!this.ctx || !this.masterGain || !this.whiteNoise) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1950, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.26);
    const oscFilt = this.ctx.createBiquadFilter();
    oscFilt.type = 'bandpass';
    oscFilt.frequency.setValueAtTime(2400, now);
    oscFilt.frequency.exponentialRampToValueAtTime(480, now + 0.26);
    oscFilt.Q.value = 3.0;
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(0.32, now + 0.01);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.30);
    osc.connect(oscFilt);
    oscFilt.connect(og);
    og.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.32);

    const crack = this.ctx.createBufferSource();
    crack.buffer = this.whiteNoise;
    const cf = this.ctx.createBiquadFilter();
    cf.type = 'highpass';
    cf.frequency.value = 1800;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.18, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    crack.connect(cf);
    cf.connect(cg);
    cg.connect(this.masterGain);
    crack.start(now, Math.random(), 0.24);
  }

  // Super Pursuit Mode turbine spool-up + mechanical aero servo sweep
  playSpmEngage(engaging: boolean): void {
    if (!this.ctx || !this.masterGain || !this.pinkNoise) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(engaging ? 340 : 1280, now);
    osc.frequency.exponentialRampToValueAtTime(engaging ? 1680 : 320, now + 0.65);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(0.20, now + 0.10);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.75);

    const ns = this.ctx.createBufferSource();
    ns.buffer = this.pinkNoise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(engaging ? 550 : 2100, now);
    f.frequency.exponentialRampToValueAtTime(engaging ? 2400 : 480, now + 0.65);
    f.Q.value = 1.6;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.22, now + 0.08);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.70);
    ns.connect(f);
    f.connect(ng);
    ng.connect(this.masterGain);
    ns.start(now, Math.random(), 0.75);
  }

  // Crisp metallic spark & glass crunch accent
  playSparks(): void {
    if (!this.ctx || !this.masterGain || !this.whiteNoise) return;
    const now = this.ctx.currentTime;
    const ns = this.ctx.createBufferSource();
    ns.buffer = this.whiteNoise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 3400 + Math.random() * 1400;
    f.Q.value = 2.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.20, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    ns.connect(f);
    f.connect(g);
    g.connect(this.masterGain);
    ns.start(now, Math.random(), 0.18);
  }

  playActionWhoosh(): void {
    if (!this.ctx || !this.masterGain || !this.pinkNoise) return;
    const now = this.ctx.currentTime;
    const ns = this.ctx.createBufferSource();
    ns.buffer = this.pinkNoise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(280, now);
    f.frequency.exponentialRampToValueAtTime(980, now + 0.09);
    f.frequency.exponentialRampToValueAtTime(220, now + 0.22);
    f.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.22, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    ns.connect(f);
    f.connect(g);
    g.connect(this.masterGain);
    ns.start(now, Math.random(), 0.25);
  }

  private playExhaustPop(volume: number, freq: number): void {
    if (!this.ctx || !this.masterGain || !this.whiteNoise) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoise;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(freq, now);
    filt.frequency.exponentialRampToValueAtTime(Math.max(55, freq * 0.35), now + 0.09);
    filt.Q.value = 1.4;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.28 * volume, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    src.connect(filt);
    filt.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 1.5, 0.14);
  }

  private playFootstep(): void {
    if (!this.ctx || !this.masterGain || !this.pinkNoise) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkNoise;

    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 320 + Math.random() * 160;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    src.connect(filt);
    filt.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 1.5, 0.09);
  }

  playDoorThud(): void {
    if (!this.ctx || !this.masterGain || !this.pinkNoise) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.11);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.36, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);

    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkNoise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1650;
    bp.Q.value = 2.2;
    const lg = this.ctx.createGain();
    lg.gain.setValueAtTime(0.001, now + 0.015);
    lg.gain.linearRampToValueAtTime(0.22, now + 0.02);
    lg.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    src.connect(bp);
    bp.connect(lg);
    lg.connect(this.masterGain);
    src.start(now + 0.015, Math.random() * 1.4, 0.06);
  }

  playCollision(intensity: number): void {
    if (!this.ctx || !this.masterGain || !this.pinkNoise) return;
    const clamped = Math.max(0.18, Math.min(1, intensity));
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(98, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.24);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.36 * clamped, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.27);

    const ns = this.ctx.createBufferSource();
    ns.buffer = this.pinkNoise;
    const nf = this.ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = 380;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.32 * clamped, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    ns.connect(nf);
    nf.connect(ng);
    ng.connect(this.masterGain);
    ns.start(now, Math.random(), 0.24);
  }

  playMissionComplete(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + i * 0.085;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.68);
    });
  }

  dispose(): void {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    try {
      this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.unlocked = false;
  }
}
