/**
 * Night ambience for the homepage 3D story, generated live with the Web Audio API (no audio
 * files): crickets, water lapping, a breeze and a distant city hum outside; through the
 * glass the outside goes muffled, the room has a low tone and the fire crackles as you pass.
 * Movement has sound too: the glass door glides, and footsteps fall on the oak floor while
 * you walk through the house.
 *
 * The 3D scene writes `ambienceMix` every frame (cheap number writes); the running ambience
 * reads it ten times a second and glides toward it. Starts only from a user gesture
 * (browsers block audio otherwise): see SoundToggle.
 */
export const ambienceMix = {
  /** 0 outdoors … 1 inside the villa */
  indoor: 0,
  /** 0 … 1, how close the camera is to the fireplace */
  fire: 0,
  /** 0 … 1, fades everything out (the contact form) */
  duck: 0,
  /** 0 … 1, how actively the camera is walking indoors (drives footsteps) */
  walking: 0,
  /** 0 … 1, how far the sliding door is open (a change plays the glide) */
  door: 0,
};

type Stop = () => void;

export function startAmbience(): Stop {
  const AC: typeof AudioContext | undefined =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return () => {};
  const ctx = new AC();
  void ctx.resume();
  const now = () => ctx.currentTime;

  const master = ctx.createGain();
  master.gain.value = 0;
  master.gain.setTargetAtTime(0.8, now(), 0.8); // fade in
  master.connect(ctx.destination);

  // three seconds of white noise, shared by every source
  const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const sources: AudioScheduledSourceNode[] = [];
  const noiseSrc = () => {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    s.start(0, Math.random() * 3);
    sources.push(s);
    return s;
  };
  const filter = (type: BiquadFilterType, freq: number, q = 0.7) => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  };
  const gain = (v: number) => {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  };
  /** A slow wobble added to an AudioParam (waves, gusts). */
  const lfo = (param: AudioParam, hz: number, depth: number) => {
    const o = ctx.createOscillator();
    o.frequency.value = hz;
    const d = gain(depth);
    o.connect(d).connect(param);
    o.start();
    sources.push(o);
  };

  // ---------- outside: through a lowpass that closes when you go indoors ----------
  const outBus = gain(1);
  const muffle = filter("lowpass", 16000, 0.5);
  outBus.connect(muffle).connect(master);

  const water = gain(0.28);
  noiseSrc().connect(filter("lowpass", 420)).connect(water).connect(outBus);
  lfo(water.gain, 0.13, 0.12);
  lfo(water.gain, 0.37, 0.07);

  const breeze = gain(0.05);
  noiseSrc()
    .connect(filter("bandpass", 750, 0.5))
    .connect(breeze)
    .connect(outBus);
  lfo(breeze.gain, 0.06, 0.035);

  const hum = gain(0.1);
  noiseSrc().connect(filter("lowpass", 130)).connect(hum).connect(outBus);

  // crickets: short chirp trains at ~4.5 kHz, a few individuals placed left and right
  const crickets = [-0.7, 0.2, 0.8].map((pan, i) => {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = 4300 + i * 260;
    const env = gain(0);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    o.connect(env).connect(p).connect(gain(0.05)).connect(outBus);
    o.start();
    sources.push(o);
    return { env, next: now() + Math.random() * 1.5 };
  });

  // ---------- inside: room tone, and the fire (rumble + crackles) ----------
  const inBus = gain(0);
  inBus.connect(master);
  noiseSrc().connect(filter("lowpass", 170)).connect(gain(0.05)).connect(inBus);

  const fireBus = gain(0);
  fireBus.connect(master);
  noiseSrc().connect(filter("lowpass", 260)).connect(gain(0.22)).connect(fireBus);
  const crackle = gain(0);
  noiseSrc().connect(filter("highpass", 2400)).connect(crackle).connect(fireBus);

  // ---------- movement: footsteps on oak, the glass door's glide ----------
  /** One-shot noise through a filter, with a fast attack and an exponential decay. */
  const burst = (
    at: number,
    type: BiquadFilterType,
    freq: number,
    q: number,
    peak: number,
    decay: number,
    pan = 0,
  ) => {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const f = filter(type, freq, q);
    const g = gain(0);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    s.connect(f).connect(g).connect(p).connect(master);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0005, at + decay);
    s.start(at, Math.random() * 2);
    s.stop(at + decay + 0.05);
    return f;
  };
  let nextStep = 0,
    stepSide = 1,
    prevDoor = ambienceMix.door,
    glideUntil = 0;
  const steps = (t: number) => {
    const { walking, indoor, duck } = ambienceMix;
    if (walking < 0.25 || indoor < 0.5 || duck > 0.5) return void (nextStep = t + 0.15);
    while (nextStep < t + 0.2) {
      const at = Math.max(nextStep, t + 0.01);
      const v = 0.25 + 0.35 * walking;
      stepSide = -stepSide;
      burst(at, "bandpass", 180 + Math.random() * 60, 1.1, v, 0.16, stepSide * 0.15); // the step
      burst(at + 0.012, "highpass", 3200, 0.7, v * 0.12, 0.03, stepSide * 0.15); // heel on wood
      nextStep = at + 0.42 + Math.random() * 0.05;
    }
  };
  const doorGlide = (t: number) => {
    const d = ambienceMix.door;
    if (Math.abs(d - prevDoor) > 0.003 && t > glideUntil && ambienceMix.duck < 0.5) {
      // a soft rolling whoosh with a low rumble from the track
      const f = burst(t + 0.01, "bandpass", 900, 2, 0.22, 1.25);
      f.frequency.linearRampToValueAtTime(1500, t + 1.1);
      burst(t + 0.01, "lowpass", 140, 0.7, 0.18, 1.1);
      glideUntil = t + 1.3;
    }
    prevDoor = d;
  };

  // ---------- scheduling and mixing, 10 times a second ----------
  const tick = () => {
    const t = now();
    steps(t);
    doorGlide(t);
    for (const c of crickets)
      if (t + 0.25 > c.next) {
        // three or four 18 ms pulses, then a pause
        const pulses = 3 + Math.floor(Math.random() * 2);
        for (let k = 0; k < pulses; k++) {
          const s = c.next + k * 0.045;
          c.env.gain.setValueAtTime(0, s);
          c.env.gain.linearRampToValueAtTime(1, s + 0.004);
          c.env.gain.linearRampToValueAtTime(0, s + 0.018);
        }
        c.next += 0.7 + Math.random() * 1.1;
      }
    if (Math.random() < 0.55) {
      // a crackle: a sharp spike that decays fast
      const s = t + Math.random() * 0.1;
      crackle.gain.setValueAtTime(0.5 + Math.random() * 0.5, s);
      crackle.gain.exponentialRampToValueAtTime(0.001, s + 0.03 + Math.random() * 0.05);
    }
    const { indoor, fire, duck } = ambienceMix;
    const live = 1 - duck;
    outBus.gain.setTargetAtTime((1 - 0.65 * indoor) * live, t, 0.3);
    muffle.frequency.setTargetAtTime(16000 - 15300 * indoor, t, 0.3);
    inBus.gain.setTargetAtTime(indoor * live, t, 0.3);
    fireBus.gain.setTargetAtTime(fire * live, t, 0.25);
  };
  tick();
  const timer = window.setInterval(tick, 100);

  return () => {
    window.clearInterval(timer);
    master.gain.setTargetAtTime(0, now(), 0.25); // fade out, then release the audio device
    window.setTimeout(() => {
      for (const s of sources) {
        try {
          s.stop();
        } catch {
          // already stopped
        }
      }
      void ctx.close();
    }, 900);
  };
}
