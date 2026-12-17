import { parseBlob, selectCover } from "music-metadata";

// Only the host reads tags. Keep the compressed image, never the audio blob.
const covers = new Map();
const images = new Map();
export async function readCover(id, file) {
  try {
    const { common } = await parseBlob(file, {
      skipCovers: false,
      skipPostHeaders: true,
    });
    const pic = selectCover(common.picture);
    if (!pic || pic.data.length > 16 * 1024 * 1024) return;
    const blob = new Blob([pic.data], { type: pic.format });
    covers.set(id, blob);
    if (images.has(id)) loadImage(id, blob);
  } catch {} // Missing or malformed tags must never block audio.
}

async function loadImage(id, source) {
  const entry = images.get(id);
  const local = source instanceof Blob;
  const url = local ? URL.createObjectURL(source) : source;
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = url;
    await img.decode();
    if (images.get(id) === entry && (local || !entry.embedded)) {
      entry.embedded = local;
      entry.image = img;
      refresh();
    }
    return true;
  } catch {
    return false;
  } finally {
    if (local) URL.revokeObjectURL(url);
  }
}

function artwork(track) {
  if (!images.has(track.id)) {
    images.set(track.id, { image: poster(track.title) });
    if (covers.has(track.id)) loadImage(track.id, covers.get(track.id));
    else if (track.cover) {
      const large = track.cover
        .replace("-large.", "-t500x500.")
        .replace("/mqdefault.jpg", "/maxresdefault.jpg");
      loadImage(track.id, large).then((ok) => {
        if (!ok && large !== track.cover && images.has(track.id))
          loadImage(track.id, track.cover);
      });
    }
  }
  return images.get(track.id).image;
}

// An orbital print for demos and untagged files.
function poster(title) {
  const art = document.createElement("canvas");
  art.width = art.height = 1024;
  const c = art.getContext("2d");
  const hue = Array.from(title).reduce(
    (a, ch) => (a * 31 + ch.codePointAt(0)) % 360,
    0,
  );
  const sky = c.createLinearGradient(0, 0, 550, 1024);
  [
    [0, 0, 14],
    [0.42, 45, 54],
    [0.7, 95, 66],
    [1, 15, 16],
  ].forEach(([stop, h, l]) =>
    sky.addColorStop(stop, `hsl(${hue + h} 92% ${l}%)`),
  );
  c.fillStyle = sky;
  c.fillRect(0, 0, 1024, 1024);
  c.fillStyle = "#fff9";
  for (let i = 1; i < 1100; i++)
    c.fillRect(
      512 + 512 * Math.sin(i * 31),
      512 + 512 * Math.sin(i * i),
      i % 3,
      i % 3,
    );
  c.translate(512, 475);
  const sun = c.createLinearGradient(0, -300, 0, 300);
  sun.addColorStop(0, "#fffbb0");
  sun.addColorStop(0.55, "#ff6384");
  sun.addColorStop(1, "#5500ab");
  c.fillStyle = sun;
  c.beginPath();
  c.arc(0, 0, 295, 0, Math.PI * 2);
  c.fill();
  c.rotate(-0.43);
  for (let i = 0; i < 60; i++) {
    c.strokeStyle = i % 5 ? "#fff7" : "#fff";
    c.lineWidth = i % 5 ? 1 : 4;
    c.beginPath();
    c.ellipse(0, 0, 330 + i * 12, 60 + i * 4, 0, 0, Math.PI * 2);
    c.stroke();
  }
  return art;
}

// Shuffle without replacement. Give every scene its own scale, symmetry and
// lifetime. The transition clock runs only while the host is listening.
const bag = [];
let pattern = -1,
  intensity = 0,
  elapsed = 0,
  lifetime = 0,
  following = 0,
  morph = 0,
  fadeIn = 0,
  transition = 0,
  rest = 0,
  mode = "liquid";
function pick(previous) {
  if (!bag.length) {
    if (mode === "geometric") bag.push(5, 6, 7, 8, 9);
    else bag.push(0, 1, 2, 3, 4);
  }
  const choices = bag.filter((mode) => mode !== previous);
  const choice = choices[Math.floor(Math.random() * choices.length)];
  bag.splice(bag.indexOf(choice), 1);
  return choice + Math.random() * 0.99;
}
function ease(value) {
  const x = Math.min(1, Math.max(0, value));
  return x * x * (3 - 2 * x);
}
// Liquid melts into the cover. Geometric crossfades directly between patterns.
function evolve(dt) {
  elapsed += dt;
  if (!lifetime || elapsed >= lifetime) {
    const liquid = mode === "liquid";
    fadeIn = !lifetime ? 1.5 : liquid ? 8 + Math.random() * 4 : 0;
    pattern = lifetime ? following : pick(Math.floor(pattern));
    following = pick(Math.floor(pattern));
    rest = liquid ? 3 + Math.random() * 3 : 0;
    transition = liquid ? 7 + Math.random() * 4 : 5;
    elapsed = 0;
    lifetime = fadeIn + 10 + Math.random() * 11 + transition + rest;
  }
  const fade = ease((elapsed - (lifetime - rest - transition)) / transition);
  morph = rest ? 0 : fade;
  intensity = (fadeIn ? ease(elapsed / fadeIn) : 1) * (rest ? 1 - fade : 1);
}
let canvas,
  draw,
  frame,
  last = 0,
  phase = 0,
  bass = 0,
  treble = 0,
  scene;
const bins = new Uint8Array(1024);
// Track the low-frequency attack separately from the slower pattern motion.
// Retain the last two pressure fronts so the previous ripple can travel on.
const subBins = new Float32Array(16);
const rings = new Float32Array(4); // age, strength, age, strength
let cone = 0,
  average = 0,
  armed = true;
function updateWoofer(analyser, dt) {
  analyser.getFloatFrequencyData(subBins);
  const step = analyser.context.sampleRate / analyser.fftSize;
  let power = 0;
  for (let i = 1; i < subBins.length && i * step <= 125; i++) {
    if (i * step >= 24) power += 10 ** (subBins[i] / 10);
  }
  const level = Math.min(1, Math.sqrt(power) * 7);
  const attack = Math.max(0, level - average);
  average += (level - average) * (1 - Math.exp(-dt / 0.42));
  const target = Math.min(1, level * 0.37 + attack * 1.6);
  cone +=
    (target - cone) * (1 - Math.exp(-dt / (target > cone ? 0.038 : 0.17)));
  rings[0] += dt;
  rings[2] += dt;
  if (attack < 0.055) armed = true;
  if (armed && attack > 0.105 && (!rings[1] || rings[0] > 0.19)) {
    rings[2] = rings[0];
    rings[3] = rings[1];
    rings[0] = 0;
    rings[1] = Math.min(1, attack * 2.7);
    armed = false;
  }
}
export function visualize(
  track,
  next,
  analyser,
  playing,
  blend,
  selected,
  woofer = false,
) {
  if (!woofer || !playing || !track) {
    cone = average = 0;
    rings.fill(0);
    armed = true;
  }
  if (!playing || !track || selected !== mode) {
    elapsed = intensity = lifetime = morph = 0;
    if (selected !== mode) {
      bag.length = 0;
      mode = selected;
    }
  }
  if (!track) {
    scene = null;
    images.clear();
    if (canvas) canvas.hidden = true;
    document.body.classList.remove("visualizing");
    return;
  }
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.id = "visualizer";
    canvas.setAttribute("aria-hidden", "true");
    document.body.prepend(canvas);
    draw = renderer(canvas);
    canvas.addEventListener("webglcontextlost", (event) =>
      event.preventDefault(),
    );
    canvas.addEventListener("webglcontextrestored", () => {
      draw = renderer(canvas);
      refresh();
    });
    new ResizeObserver(refresh).observe(canvas);
    document.addEventListener("visibilitychange", refresh);
  }
  canvas.hidden = false;
  document.body.classList.add("visualizing");
  for (const id of images.keys())
    if (id !== track.id && id !== next?.id) images.delete(id);
  scene = { track, next, analyser, playing, blend, woofer };
  refresh();
}
function refresh() {
  if (!frame && scene && !document.hidden) frame = requestAnimationFrame(paint);
}
function paint(now) {
  frame = null;
  if (!scene || document.hidden) return;
  const { track, next, analyser, playing, blend } = scene;
  const animate = playing && analyser;
  if (animate) {
    refresh();
    if (now - last < 32) return;
    analyser.getByteFrequencyData(bins);
    const energy = (lo, hi) => {
      const step = analyser.context.sampleRate / analyser.fftSize;
      let sum = 0,
        count = 0;
      for (
        let i = Math.ceil(lo / step);
        i * step < hi && i < bins.length;
        i++
      ) {
        sum += bins[i];
        count++;
      }
      return (sum / (255 * count)) ** 2;
    };
    const low = Math.min(1, 1.35 * energy(35, 160));
    const dt = Math.min(0.25, (now - last) / 1000);
    if (scene.woofer) updateWoofer(analyser, dt);
    if (mode === "classic") {
      // Preserve the original fast attack, release and animation speed.
      bass += (low - bass) * (low > bass ? 0.82 : 0.25);
      treble += (energy(1800, 6800) - treble) * 0.45;
      phase += Math.min(0.07, dt) * (0.45 + bass + treble);
      intensity = 1;
    } else {
      bass += (low - bass) * (1 - Math.exp(-dt / (low > bass ? 0.24 : 0.65)));
      treble += (energy(1800, 6800) - treble) * (1 - Math.exp(-dt / 0.5));
      if (mode !== "off") evolve(dt);
      phase +=
        dt *
        (mode === "geometric"
          ? 0.48 + 0.72 * bass + 0.5 * treble
          : 0.28 + 0.32 * bass + 0.16 * treble);
    }
  } else bass = treble = 0;
  last = now;
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  const scale = Math.min(devicePixelRatio, Math.sqrt(1050000 / (w * h)));
  if (canvas.width !== Math.round(w * scale))
    canvas.width = Math.round(w * scale);
  if (canvas.height !== Math.round(h * scale))
    canvas.height = Math.round(h * scale);
  const a = artwork(track),
    b = next && animate ? artwork(next) : a;
  draw(
    a,
    b,
    animate ? Math.min(1, Math.max(0, blend())) : 0,
    phase,
    bass,
    treble,
  );
}

function fallback(canvas) {
  const c = canvas.getContext("2d");
  let copy;
  function distort(w, h) {
    if (!scene.woofer || (cone < 0.001 && rings[0] > 1.25)) return;
    copy ??= document.createElement("canvas");
    if (copy.width !== w) copy.width = w;
    if (copy.height !== h) copy.height = h;
    copy.getContext("2d").drawImage(canvas, 0, 0);
    const size = Math.min(w, h);
    c.save();
    c.globalAlpha = 1;
    c.translate(w / 2, h / 2);
    // Resample concentric bands from the finished frame, including the patterns.
    for (let i = 1; i <= 38; i++) {
      const r = (i - 0.5) / 50;
      let push = 0.29 * cone * Math.exp(-20 * r * r);
      for (const j of [0, 2]) {
        const d = r - 0.68 * rings[j];
        push +=
          (0.014 *
            rings[j + 1] *
            Math.exp(-120 * d * d - 1.6 * rings[j]) *
            Math.sin(39 * d)) /
          Math.max(0.085, r);
      }
      if (Math.abs(push) < 0.001) continue;
      c.save();
      c.beginPath();
      c.arc(0, 0, (i * size) / 50 + 0.5, 0, 2 * Math.PI);
      if (i > 1) c.arc(0, 0, ((i - 1) * size) / 50, 0, 2 * Math.PI, true);
      c.clip("evenodd");
      const scale = 1 / (1 - push);
      c.drawImage(
        copy,
        (-w * scale) / 2,
        (-h * scale) / 2,
        w * scale,
        h * scale,
      );
      c.restore();
    }
    c.restore();
  }
  return (a, b, m, t, low, high) => {
    const { width: w, height: h } = canvas;
    const classic = mode === "classic";
    const strength = classic ? 0 : intensity * Math.min(1, 0.38 + low + high);
    const hue = classic
      ? 65 * low * Math.sin(t) + 100 * high
      : strength * 26 * Math.sin(t * 0.63);
    canvas.style.filter = hue ? `hue-rotate(${hue}deg)` : "none";
    function fill(img, alpha) {
      const s =
        Math.max(w / img.width, h / img.height) *
        (1 + (classic ? 0.08 * low : 0.025 * strength));
      c.globalAlpha = alpha;
      c.drawImage(
        img,
        (w - img.width * s) / 2,
        (h - img.height * s) / 2,
        img.width * s,
        img.height * s,
      );
    }
    fill(a, 1);
    if (m) fill(b, m);
    if (!strength) return distort(w, h);
    // Layer soft iridescent ribbons on devices without WebGL.
    c.save();
    c.globalCompositeOperation = "screen";
    const size = Math.min(w, h);
    for (const [style, weight] of [
      [pattern, 1 - morph],
      [following, morph],
    ]) {
      if (!weight) continue;
      if (style >= 5) {
        c.save();
        c.translate(w / 2, h / 2);
        c.globalAlpha = strength * weight * 0.32;
        const sides = Math.floor(style) - 2;
        for (let j = 1; j <= 16; j++) {
          c.strokeStyle = `hsl(${t * 14 + style * 67 + j * 5} 95% 72%)`;
          const radius = size * (j / 20 + low * 0.024);
          c.beginPath();
          for (let i = 0; i < sides; i++) {
            const angle =
              (i * 2 * Math.PI) / sides +
              t * 0.12 +
              j * 0.14 * Math.sin(t * 0.21 + style);
            c.lineTo(radius * Math.cos(angle), radius * Math.sin(angle));
          }
          c.closePath();
          c.stroke();
        }
        c.restore();
        continue;
      }
      c.globalAlpha = strength * weight * 0.36;
      for (let i = 0; i < 5; i++) {
        const a = i * 1.257 + style + t * 0.32;
        const x = w * (0.5 + 0.43 * Math.cos(a)),
          y = h * (0.5 + 0.38 * Math.sin(a * 1.7 + t * 0.18));
        const glow = c.createRadialGradient(
          x,
          y,
          0,
          x,
          y,
          size * (0.52 + 0.08 * Math.sin(t + a)),
        );
        const hue = 165 + 125 * Math.sin(i * 2.7 + t * 0.34 + style);
        glow.addColorStop(0, "transparent");
        glow.addColorStop(0.58, `hsla(${hue},100%,60%,0.24)`);
        glow.addColorStop(0.7, `hsla(${hue},100%,66%,0.86)`);
        glow.addColorStop(1, "transparent");
        c.fillStyle = glow;
        c.fillRect(0, 0, w, h);
      }
    }
    c.restore();
    distort(w, h);
  };
}

const fragment = `
precision highp float;
uniform sampler2D first,second;
uniform float cone;
uniform vec4 rings;
uniform float time,bass,highs,progress,aspect,ratioA,ratioB,styleA,styleB,morph,intensity;
varying vec2 uv;
vec2 cover(vec2 p,float ratio){
  return .5+p*min(vec2(1.),vec2(aspect/ratio,ratio/aspect));
}
vec3 art(vec2 p,float fade){
  return mix(texture2D(first,cover(p,ratioA)).rgb,texture2D(second,cover(p,ratioB)).rgb,fade);
}
mat2 turn(float a){return mat2(cos(a),-sin(a),sin(a),cos(a));}
// xy samples the mirrored art, z carries luminous contours.
vec3 geometry(vec2 q,float style,float pulse){
  float seed=fract(style);
  float t=time*(.45+.32*seed)+seed*13.;
  vec2 v=turn(.21*t)*q*(.8+.65*seed);
  float r=length(v);
  float a=atan(v.y,v.x+.00001);
  float arms=4.+floor(seed*7.);
  if(style<1.){
    float sector=6.283185/arms;
    float angle=abs(mod(a,sector)-.5*sector);
    vec2 k=r*vec2(cos(angle),sin(angle));
    vec2 f=k*3.;
    float glow=0.;
    for(int i=0;i<3;i++){
      f=turn(.65+.2*sin(t*.45))*abs(f)*1.6-vec2(1.,.72);
      glow+=.016/(.023+abs(length(f)-.65-.15*pulse));
    }
    return vec3(k,glow);
  }
  if(style<2.){
    // Curving interference bands
    vec2 f=v;
    for(int i=1;i<=3;i++){
      float n=float(i);
      f+=.14/n*sin(f.yx*(4.+n)+vec2(t,-t*.73)*n);
    }
    return vec3(f,.047/(.055+abs(sin(19.*f.x+7.*f.y+t))));
  }
  if(style<3.){
    // Spiral rosette
    float spiral=a*arms+sin(r*6.-t)*3.+t;
    float petal=cos(spiral);
    vec2 k=turn(r*3.+.15*petal)*v;
    return vec3(k,.045/(.06+abs(sin(23.*r+2.*petal-t))));
  }
  if(style<4.){
    // Nested, mirrored diamonds
    vec2 k=abs(fract(v*(2.+seed)+.5)-.5);
    float d=k.x+k.y+.1*sin(t+8.*r);
    return vec3(k,.037/(.046+abs(sin(11.*d+t))));
  }
  // Liquid refraction from two drifting ripple sources
  vec2 offset=.32*vec2(sin(t*.81),cos(t*.53));
  vec2 waves=sin(vec2(length(v-offset),length(v+offset))*24.-t*2.);
  return vec3(v+waves*.076,.06/(.08+abs(waves.x+waves.y)));
}
// Five related flow fields, each continuous across the image.
float motif(vec2 p,float t,float seed,float style){
  float r=length(p);
  float a=atan(p.y,p.x+.00001);
  float petals=3.+floor(seed*5.);
  if(style<1.) {
    // Radial folds like the underside of a mushroom cap.
    return r*11.+1.45*sin(a*petals+2.6*r-t)*smoothstep(0.,.42,r);
  }
  if(style<2.) {
    return p.y*7.+1.7*sin(p.x*4.+t)+.7*cos(p.y*6.-t*.71);
  }
  if(style<3.) {
    return 3.*sin(3.*p.x+t*.62)+2.4*cos(4.*p.y-t*.54)+sin(4.5*r-t);
  }
  if(style<4.) {
    vec2 d=.38*vec2(cos(.54*t),sin(.71*t));
    return 6.*(length(p-d)+length(p+d))+.7*sin(p.x*5.-t);
  }
  return 9.*r+2.*sin(petals*a-5.*r+t)*smoothstep(0.,.48,r);
}
vec3 classic(vec2 p){
  vec2 q=p*vec2(aspect,1.);
  float r=length(q);
  float level=min(1.,bass+highs*2.);
  float pulse=sin(23.*r-5.*time);
  p*=1.-bass*(.08+.025*pulse);
  p+=.005*bass*vec2(sin(time*36.),cos(time*29.));
  // Fold a rotating sector into a sixfold mirror, then repeat at smaller scales.
  float sector=1.047198;
  float angle=abs(mod(atan(q.y,q.x+.00001)+time*.14,sector)-.5*sector);
  vec2 k=r*vec2(cos(angle),sin(angle));
  vec2 f=k*3.;
  float lines=0.;
  for(int i=0;i<3;i++){
    f=turn(.65+.2*sin(time*.45))*abs(f)*1.6-vec2(1.,.72);
    lines+=.016/(.023+abs(length(f)-.65-.15*pulse));
  }
  float field=.5+.24*sin(9.*k.x+time+sin(17.*k.y))+.21*sin(20.*k.y-2.*time)+.05*pulse;
  float fade=smoothstep(.35*field,.65+.35*field,progress);
  vec3 color=art(p,fade);
  vec2 mirror=turn(time*.18)*(fract(k*.8+.5)-.5);
  color=mix(color,art(mirror,fade),level*smoothstep(.12,.9,field)*.78);
  vec3 axis=vec3(.57735);
  float hue=level*1.65*sin(time+field*3.);
  color=color*cos(hue)+cross(axis,color)*sin(hue)+axis*dot(axis,color)*(1.-cos(hue));
  vec3 neon=.55+.45*cos(vec3(0.,2.,4.)+time+6.*r);
  color+=neon*lines*(bass*.95+highs*3.5);
  return color;
}
vec3 scene(vec2 p,float fade,float style){
  float seed=fract(style);
  float t=time+seed*19.;
  vec2 q=p*vec2(aspect,1.);
  if(style>=5.){
    float r=length(q);
    float pulse=sin(19.*r-3.*time);
    float level=intensity*min(1.,.32+.76*bass+highs);
    vec3 shape=geometry(q,style-5.,pulse);
    vec2 k=turn(time*.12)*shape.xy;
    vec2 mirror=abs(mod(k+.5,2.)-1.)-.5;
    float field=.5+.24*sin(9.*k.x+time+sin(17.*k.y))+.21*sin(20.*k.y-2.*time)+.05*pulse;
    vec3 color=art(p*(1.-intensity*bass*(.045+.015*pulse)),fade);
    color=mix(color,art(mirror,fade),level*smoothstep(.12,.9,field)*.78);
    vec3 axis=vec3(.57735);
    float hue=level*1.25*sin(time+field*3.);
    color=color*cos(hue)+cross(axis,color)*sin(hue)+axis*dot(axis,color)*(1.-cos(hue));
    vec3 neon=.55+.45*cos(vec3(0.,2.,4.)+time+6.*r);
    return color+neon*shape.z*level*.72;
  }
  vec2 v=turn(.08*t)*q*(.8+.4*seed);
  // Domain warping moves the edges of the dissolve at slightly different times.
  vec2 drift=sin(v.yx*3.1+vec2(t*.67,-t*.51));
  v+=.16*drift;
  vec2 flow=sin(v.yx*4.7+drift+vec2(-.58,.73)*t);
  v+=.085*flow;
  float field=motif(v,t,seed,style)-t*.75;
  float ripple=sin(field);
  float melt=.5+.24*drift.x+.16*flow.y+.1*ripple;
  float amount=smoothstep(.22*melt,.78+.22*melt,intensity);
  float energy=min(1.,.34+.68*bass+.42*highs);
  float strength=amount*energy;
  vec2 offset=(.025*drift+.014*flow+.009*ripple)/vec2(aspect,1.);
  vec2 warped=p*(1.-strength*.037)+offset*strength*(1.-smoothstep(.24,.5,abs(p)));
  vec3 color=art(warped,fade);
  vec3 axis=vec3(.57735);
  float hue=strength*(.38*sin(t*.4+v.y*2.)+.23*ripple);
  color=color*cos(hue)+cross(axis,color)*sin(hue)+axis*dot(axis,color)*(1.-cos(hue));
  // Soft mint, acid lime and orchid highlights with a narrow luminous core.
  vec3 neon=mix(vec3(.16,1.,.9),vec3(.79,1.,.23),.5+.5*flow.x);
  neon=mix(neon,vec3(.99,.31,.89),smoothstep(-.6,.8,cos(.42*t+v.x*3.+drift.y)));
  float band=.5+.5*cos(field*2.+.42*flow.y);
  float glow=.16*band+.23*pow(band,6.)+.23*pow(band,32.);
  color+=strength*glow*neon*(1.-color*.83);
  return color;
}
float pressure(float r,vec2 wave){
  float d=r-.68*wave.x;
  return wave.y*exp(-120.*d*d-1.6*wave.x)*sin(39.*d);
}
void main(){
  vec2 p=uv-.5;
  // Warp the shared coordinates before sampling the cover or either pattern.
  if(cone>0. || rings.y>0.){
    float r=length(p*vec2(aspect,1.))/min(aspect,1.);
    float push=.29*cone*exp(-20.*r*r);
    push+=.014*(pressure(r,rings.xy)+pressure(r,rings.zw))/max(.085,r);
    p*=1.-push*(1.-smoothstep(.42,.5,max(abs(p.x),abs(p.y))));
  }
  float fade=smoothstep(0.,1.,progress);
  if(intensity<=0.){
    gl_FragColor=vec4(art(p,fade),1.);
    return;
  }
  if(styleA<0.){
    gl_FragColor=vec4(classic(p),1.);
    return;
  }
  vec3 color=scene(p,fade,styleA);
  if(morph>0.)color=mix(color,scene(p,fade,styleB),morph);
  gl_FragColor=vec4(color,1.);
}
`;
function renderer(surface) {
  const gl = surface.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: "low-power",
  });
  if (!gl) return fallback(canvas);
  const program = gl.createProgram();
  function shader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(program, s);
    gl.deleteShader(s);
  }
  shader(
    gl.VERTEX_SHADER,
    `attribute vec2 pos;varying vec2 uv;
    void main(){uv=pos*vec2(.5,-.5)+.5;gl_Position=vec4(pos,0.,1.);}`,
  );
  shader(gl.FRAGMENT_SHADER, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const replacement = canvas.cloneNode();
    canvas.replaceWith(replacement);
    canvas = replacement;
    return fallback(canvas);
  }
  gl.useProgram(program);
  const pos = gl.getAttribLocation(program, "pos");
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(pos);
  gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
  const uniform = (name) => gl.getUniformLocation(program, name);
  const waves = uniform("rings");
  const uniforms = [
    "progress",
    "time",
    "bass",
    "highs",
    "aspect",
    "ratioA",
    "ratioB",
    "styleA",
    "styleB",
    "morph",
    "intensity",
    "cone",
  ].map(uniform);
  const max = Math.min(2048, gl.getParameter(gl.MAX_TEXTURE_SIZE));
  const uploads = ["first", "second"].map((name, i) => {
    gl.uniform1i(uniform(name), i);
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    for (const dir of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, dir, gl.CLAMP_TO_EDGE);
    let last;
    return (img) => {
      if (img === last) return;
      last = img;
      const scale = max / Math.max(img.width, img.height);
      if (scale < 1) {
        const small = document.createElement("canvas");
        small.width = img.width * scale;
        small.height = img.height * scale;
        small.getContext("2d").drawImage(img, 0, 0, small.width, small.height);
        img = small;
      }
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    };
  });
  return (a, b, m, t, low, high) => {
    uploads[0](a);
    uploads[1](b);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform4fv(waves, rings);
    [
      m,
      t,
      low,
      high,
      canvas.width / canvas.height,
      a.width / a.height,
      b.width / b.height,
      mode === "classic" ? -1 : pattern,
      following,
      morph,
      intensity,
      cone,
    ].forEach((value, i) => gl.uniform1f(uniforms[i], value));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}
