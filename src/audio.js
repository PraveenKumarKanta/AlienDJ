export function analyze(buffer, scale = 1) {
  const data = buffer.getChannelData(0),
    step = Math.round(buffer.sampleRate / 100),
    n = Math.ceil(data.length / step);
  const bass = new Float32Array(n),
    onset = new Float32Array(n),
    wave = Array(600).fill(0);
  let subLow = 0,
    low = 0,
    last = 0,
    alpha = 1 - Math.exp((-2 * Math.PI * 145) / buffer.sampleRate);
  for (let i = 0; i < n; i++) {
    let energy = 0,
      sub = 0;
    for (let j = i * step; j < Math.min(data.length, (i + 1) * step); j++) {
      const v = data[j] / scale;
      low += (v - low) * alpha;
      subLow += (low - subLow) * alpha;
      sub += subLow * subLow;
      energy += v * v;
    }
    bass[i] = Math.sqrt(sub / step);
    const rms = Math.sqrt(energy / step),
      k = Math.floor((i * 600) / n);
    wave[k] = Math.max(wave[k], rms);
    onset[i] =
      Math.max(0, rms - last) + Math.max(0, bass[i] - (bass[i - 2] || 0));
    last = rms;
  }
  const peak = Math.max(...wave) || 1;
  let best = 0,
    bpm = 120,
    phase = 0;
  for (let b = 80; b <= 170; b++) {
    const period = 6000 / b;
    let sum = 0;
    for (let i = 0; i < n - period - 1; i++) {
      const j = Math.round(i + period);
      sum += onset[i] * (onset[j] + 0.4 * (onset[j - 1] + onset[j + 1]));
    }
    if (sum > best) {
      best = sum;
      bpm = b;
    }
  }
  const beat = 6000 / bpm;
  best = 0;
  for (let p = 0; p < beat; p++) {
    let score = 0;
    for (let i = p; i < n; i += beat) score += onset[Math.floor(i)];
    if (score > best) {
      best = score;
      phase = p;
    }
  }
  // Rank beats by sustained bass return after a quieter passage.
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + bass[i];
  const drops = [],
    span = Math.round(beat * 4);
  for (let i = phase; i < n - span; i += beat) {
    const j = Math.round(i);
    if (j < span) continue;
    const before = prefix[j] - prefix[j - span],
      after = prefix[j + span] - prefix[j];
    if (after > before * 1.35 && after > (prefix[n] / n) * span * 0.8)
      drops.push({ time: i / 100, score: after - before });
  }
  return {
    duration: buffer.duration,
    bassStarts: detectBass(bass),
    bpm,
    phase: phase / 100,
    drops: drops
      .sort((a, b) => b.score - a.score)
      .slice(0, 20)
      .map((x) => x.time),
    wave: wave.map((x) => Math.round(100 * Math.pow(x / peak, 0.75))),
  };
}
// Find sustained bass regions on a 50 ms grid, ignoring isolated hits.
function detectBass(bass) {
  const envelope = [],
    starts = [];
  for (let i = 0; i < bass.length; i += 5) {
    let energy = 0;
    for (let j = i; j < Math.min(i + 5, bass.length); j++)
      energy += bass[j] * bass[j];
    envelope.push(Math.sqrt(energy / 5));
  }
  const sorted = [...envelope].sort((a, b) => a - b);
  const threshold = Math.max(
    0.006,
    sorted[Math.floor(sorted.length * 0.9)] * 0.48,
  );
  let last = -20;
  for (let i = 0; i < envelope.length; i++) {
    if (envelope[i] < threshold) continue;
    if (
      i - last >= 8 &&
      envelope.slice(i, i + 18).filter((v) => v >= threshold).length >= 4
    )
      starts.push({ start: i * 0.05, end: (i + 1) * 0.05 });
    else if (i - last < 8 && starts.length) starts.at(-1).end = (i + 1) * 0.05;
    last = i;
  }
  return starts;
}
export function autoPlan(current, next, now) {
  const bass = next.bassStarts?.find(
    (t) => t.end > next.start && t.start < next.end,
  )?.start;
  // Preserve the full intro. When bass is already present or undetectable,
  // blend over eight bars instead of forcing an abrupt handoff.
  const intro =
    bass == null || bass <= next.start + 0.1
      ? 1920 / (next.bpm || 120)
      : bass - next.start;
  const length = Math.min(
    intro,
    current.end - now,
    (next.end - next.start) * 0.99,
  );
  return { at: current.end - length, length, start: next.start };
}
export function plan(a, b, target, now = 0, seconds = 16) {
  const beat = 60 / a.bpm,
    room = Math.min(a.end - target, b.end - b.start),
    length = Math.max(0.05, Math.min(seconds, room * 0.98));
  let center = target + length / 2;
  const snap = a.drops.find(
    (d) => Math.abs(d - center) < Math.min(3, length * 0.45),
  );
  center = snap ?? a.phase + Math.round((center - a.phase) / beat) * beat;
  const at = Math.max(now, Math.min(a.end - length, center - length / 2));
  const drop = b.drops.find(
    (d) =>
      d > b.start + length / 2 &&
      d < b.start + length / 2 + 3 &&
      d + length / 2 < b.end,
  );
  // Match the nearest incoming beat to the midpoint without crossing trim bounds.
  const period = 60 / b.bpm;
  const first =
    b.phase + Math.ceil((b.start + length / 2 - b.phase) / period) * period;
  const offset = (drop ?? first) - length / 2;
  const start =
    offset >= b.start && offset + length <= b.end ? offset : b.start;
  return { at, start, length };
}
export class Deck {
  constructor(
    ctx,
    buffer,
    start,
    when = ctx.currentTime,
    destination = ctx.destination,
  ) {
    this.ctx = ctx;
    this.start = start;
    this.when = when;
    if (buffer instanceof Blob) {
      this.url = URL.createObjectURL(buffer);
      this.audio = new Audio(this.url);
      this.audio.preload = "auto";
      this.audio.currentTime = start;
      this.src = ctx.createMediaElementSource(this.audio);
    } else {
      this.src = ctx.createBufferSource();
      this.src.buffer = buffer;
    }
    this.gain = ctx.createGain();
    this.filter = ctx.createBiquadFilter();
    this.filter.frequency.value = Math.min(20000, ctx.sampleRate * 0.45);
    this.filter.Q.value = -3;
    this.src.connect(this.filter).connect(this.gain).connect(destination);
    if (!this.audio) this.src.start(when, start);
    else {
      // Schedule against the audio clock so an OS suspension also pauses the set.
      this.resume = () => {
        clearTimeout(this.timer);
        if (ctx.state !== "running") return this.audio.pause();
        const delay = this.when - ctx.currentTime;
        if (delay > 0.005) {
          this.timer = setTimeout(this.resume, delay * 1000);
          return;
        }
        this.audio.play().catch((err) => {
          if (err.name !== "AbortError")
            console.warn("Set playback failed", err);
        });
      };
      ctx.addEventListener("statechange", this.resume);
      this.resume();
    }
  }
  get pos() {
    if (this.audio) return this.audio.currentTime;
    return this.start + Math.max(0, this.ctx.currentTime - this.when);
  }
  fade(incoming, time, length) {
    const f = this.filter.frequency,
      g = this.gain.gain;
    // A promoted deck may still have the incoming low-pass automation.
    f.cancelScheduledValues(0);
    g.cancelScheduledValues(0);
    this.filter.type = incoming ? "lowpass" : "highpass";
    f.value = incoming ? 450 : 20;
    f.setValueAtTime(f.value, time);
    // Open the incoming track before cutting the outgoing bass.
    f.exponentialRampToValueAtTime(incoming ? 12000 : 65, time + length * 0.55);
    f.exponentialRampToValueAtTime(incoming ? 20000 : 1500, time + length);
    g.value = incoming ? 0 : 1;
    g.setValueCurveAtTime(
      Float32Array.from({ length: 512 }, (_, i) => {
        const x = i / 511,
          phase = x * x * (3 - 2 * x);
        return Math.sin((Math.PI / 2) * (incoming ? phase : 1 - phase));
      }),
      time,
      length,
    );
  }
  cancelFade() {
    this.gain.gain.cancelScheduledValues(this.ctx.currentTime);
    this.filter.frequency.cancelScheduledValues(this.ctx.currentTime);
    this.gain.gain.value = 1;
    this.filter.frequency.value = 20;
  }
  stopAfter(seconds) {
    if (!this.audio) this.src.stop(this.ctx.currentTime + seconds);
    else this.stopTimer = setTimeout(() => this.stop(), seconds * 1000);
  }
  stop() {
    if (this.audio) {
      clearTimeout(this.timer);
      clearTimeout(this.stopTimer);
      this.ctx.removeEventListener("statechange", this.resume);
      this.audio.pause();
      this.audio.removeAttribute("src");
      this.audio.load();
      URL.revokeObjectURL(this.url);
      this.src.disconnect();
    } else this.src.stop();
    this.gain.disconnect();
  }
}
export function demo(ctx, index) {
  const rate = 24000,
    bpm = [120, 126, 112][index],
    beat = 60 / bpm;
  const buf = ctx.createBuffer(1, Math.round(96 * beat * rate), rate),
    d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) {
    const t = i / rate,
      k = Math.floor(t / beat),
      p = t % beat,
      bar = Math.floor(k / 4),
      freq = [55, 65.406, 49, 41.203][(Math.floor(bar / 2) + index) % 4];
    const gap = bar % 8 === 7 || bar === 0;
    const kick =
      0.64 *
      Math.sin(315 * p + 12 * (1 - Math.exp(-45 * p))) *
      Math.exp(-14 * p);
    const bass =
      0.22 * Math.sin(6.283 * freq * t) * Math.sin((Math.PI * p) / beat);
    const hat =
      (Math.random() - 0.5) * Math.exp(-65 * ((p + beat / 2) % beat)) * 0.26;
    const note =
      freq *
      [4, 6, 8, 12, 8, 6, 4, 3][(Math.floor((t / beat) * 2) + index) % 8];
    const lead =
      0.14 * Math.sin(6.283 * note * t) * Math.exp(-10 * (p % (beat / 2)));
    d[i] =
      (gap ? 0 : kick + bass) +
      hat +
      lead +
      0.07 * Math.sin(6.283 * freq * 3 * t);
  }
  return buf;
}
