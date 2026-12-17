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
  following,
  morph = 0,
  elapsed = 0,
  lifetime = 0;
function pick(previous) {
  if (!bag.length) bag.push(0, 1, 2, 3, 4);
  const choices = bag.filter((mode) => mode !== previous);
  const mode = choices[Math.floor(Math.random() * choices.length)];
  bag.splice(bag.indexOf(mode), 1);
  return mode + Math.random() * 0.99;
}
function evolve(dt, energy) {
  elapsed += dt * (0.85 + 0.65 * energy);
  if (!lifetime || elapsed >= lifetime) {
    pattern = following ?? pick(-1);
    following = pick(Math.floor(pattern));
    elapsed = 0;
    lifetime = 13 + Math.random() * 12;
  }
  const u = Math.max(0, 1 - (lifetime - elapsed) / 5);
  morph = u * u * (3 - 2 * u);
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
export function visualize(track, next, analyser, playing, blend) {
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
  scene = { track, next, analyser, playing, blend };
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
    bass += (low - bass) * (low > bass ? 0.82 : 0.25);
    treble += (energy(1800, 6800) - treble) * 0.45;
    const dt = Math.min(0.1, (now - last) / 1000);
    evolve(dt, bass + treble);
    phase += dt * (0.45 + bass + treble);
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
  return (a, b, m, t, low, high) => {
    const { width: w, height: h } = canvas;
    canvas.style.filter =
      "hue-rotate(" + Math.round(65 * low * Math.sin(t) + 100 * high) + "deg)";
    function fill(img, alpha) {
      const s = Math.max(w / img.width, h / img.height) * (1 + 0.08 * low);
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
    if (!low && !high) return;
    // A lighter geometric overlay for devices without WebGL.
    c.save();
    c.translate(w / 2, h / 2);
    c.globalCompositeOperation = "screen";
    for (const [style, weight] of [
      [pattern, 1 - morph],
      [following, morph],
    ]) {
      if (!weight) continue;
      c.globalAlpha = weight * Math.min(0.55, low * 0.45 + high);
      const n = 3 + Math.floor(style),
        size = Math.min(w, h);
      c.strokeStyle = `hsl(${t * 22 + style * 67} 95% 72%)`;
      c.lineWidth = 1.6;
      for (let j = 1; j <= 20; j++) {
        const radius = size * (j / 23 + low * 0.06);
        c.beginPath();
        for (let i = 0; i < n; i++) {
          const a =
            (i * 2 * Math.PI) / n +
            t * 0.17 +
            j * 0.18 * Math.sin(t * 0.23 + style);
          c.lineTo(radius * Math.cos(a), radius * Math.sin(a));
        }
        c.closePath();
        c.stroke();
      }
    }
    c.restore();
  };
}

const fragment = `
precision highp float;
uniform sampler2D first,second;
uniform float time,bass,highs,progress,aspect,ratioA,ratioB,styleA,styleB,morph;
varying vec2 uv;
vec2 cover(vec2 p,float ratio){
  return .5+p*min(vec2(1.),vec2(aspect/ratio,ratio/aspect));
}
vec3 art(vec2 p,float fade){
  return mix(texture2D(first,cover(p,ratioA)).rgb,texture2D(second,cover(p,ratioB)).rgb,fade);
}
mat2 turn(float a){return mat2(cos(a),-sin(a),sin(a),cos(a));}
// xy samples the mirrored art, z carries luminous contours.
vec3 motif(vec2 q,float style,float pulse){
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
void main(){
  vec2 p=uv-.5;
  if(bass+highs==0. && progress==0.){
    gl_FragColor=vec4(texture2D(first,cover(p,ratioA)).rgb,1.);
    return;
  }
  vec2 q=p*vec2(aspect,1.);
  float r=length(q);
  float level=min(1.,bass+highs*2.);
  float pulse=sin(23.*r-5.*time);
  p*=1.-bass*(.08+.025*pulse);
  p+=.005*bass*vec2(sin(time*36.),cos(time*29.));
  vec3 shape=motif(q,styleA,pulse);
  if(morph>0.)shape=mix(shape,motif(q,styleB,pulse),morph);
  vec2 k=shape.xy;
  float lines=shape.z;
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
    [
      m,
      t,
      low,
      high,
      canvas.width / canvas.height,
      a.width / a.height,
      b.width / b.height,
      pattern,
      following ?? 0,
      morph,
    ].forEach((value, i) => gl.uniform1f(uniforms[i], value));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}
