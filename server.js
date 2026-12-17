const express = require("express"),
  app = express(),
  http = require("http").createServer(app),
  io = new (require("socket.io").Server)(http),
  os = require("os"),
  fs = require("fs/promises"),
  path = require("path"),
  qr = require("qrcode"),
  { randomUUID: uuid, randomInt } = require("crypto"),
  music = require("./bridge/music"),
  exec = require("util").promisify(require("child_process").execFile);
process.chdir(__dirname);
const port = Number(process.env.PORT || 3852),
  ip = Object.entries(os.networkInterfaces())
    .filter(([k]) => !/virtual|vether|vpn/i.test(k))
    .flatMap(([, a]) => a)
    .find(
      (a) =>
        a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254"),
    )?.address;
const origin =
  process.env.PUBLIC_URL || "http://" + (ip || "localhost") + ":" + port;
// Source installs can update the client without restarting in-memory parties.
const packaged = require("fs").existsSync("client.bundle.js");
if (packaged) {
  app.get("/player.js", (_, res) =>
    res.sendFile(path.join(__dirname, "client.bundle.js")),
  );
}
async function prepareClient() {
  if (packaged) return;
  const client = await require("esbuild").context({
    entryPoints: ["src/app.js"],
    bundle: true,
    outfile: "public/player.js",
    minify: true,
  });
  await client.rebuild();
  await client.watch();
  http.once("close", () => client.dispose());
}
app.use(express.static("public"));
const emojiList = require("emojibase-data/en/data.json")
  .flatMap((e) => [e, ...(e.skins || [])])
  .filter((e) => Number.isFinite(e.order))
  .sort((a, b) => a.order - b.order)
  .map((e) => [e.emoji, e.label]);
const avatars = new Set(emojiList.map(([emoji]) => emoji));
function validAvatar(value) {
  return avatars.has(value);
}
app.get("/emojis", (_, res) => res.json(emojiList));
const rooms = new Map();
// Hold one process-scoped idle-sleep request across all playing rooms.
// Closing stdin or exiting Node releases it without changing Windows settings.
let guard;
function updatePower() {
  if (process.platform !== "win32") return;
  const active = [...rooms.values()].some((r) => r.playing);
  if (!active && guard) {
    guard.stdin.end();
    guard = null;
  }
  if (active && !guard) {
    const proc = require("child_process").spawn(
      music.python,
      [path.join(__dirname, "bridge", "power.py")],
      { windowsHide: true },
    );
    guard = proc;
    proc.stdout.on("data", () =>
      console.log("Windows idle sleep blocked during playback"),
    );
    proc.stderr.on("data", (data) => console.warn(data.toString()));
    proc.stdin.on("error", () => {});
    proc.on("error", (err) => console.warn(err.message));
    proc.on("close", () => {
      if (guard === proc) guard = null;
    });
  }
}
function sync(r) {
  updatePower();
  const members = [...r.users.values()];
  io.to(r.code).emit("state", {
    code: r.code,
    link: r.link,
    qr: r.qr,
    members,

    items: r.items,
    queue: r.queue,
    now: r.now,
    playing: r.playing,
    mix: r.mix,
    pos: r.pos,
    online: members.some((m) => m.host),
  });
}
function promote(r) {
  if (!r.now && r.items[r.queue[0]]?.ready) {
    r.now = r.queue.shift();
    r.pos = r.items[r.now].start;
    r.mix = null;
  }
}
function clean(x, n = 60) {
  return typeof x === "string" ? x.trim().slice(0, n) : "";
}
const valid = {
  SoundCloud: /^https:\/\/soundcloud\.com\/[\w-]+\/[\w-]+$/,
  YouTube: /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/,
};
let jobs = 0;
const waiting = [];
async function download(r, t) {
  if (jobs >= 3) await new Promise((ok) => waiting.push(ok));
  jobs++;
  try {
    if (!rooms.has(r.code)) return;
    let dir = r.dirs.get(t.id);
    if (!dir) {
      dir = await fs.mkdtemp(path.join(os.tmpdir(), "aliendj-"));
      r.dirs.set(t.id, dir);
    }
    if (t.source === "SoundCloud") {
      // Metadata scraping is optional. Still respect explicit availability errors.
      try {
        Object.assign(t, await music.resolveTrack(t.url));
      } catch (err) {
        if (err.friendly && !err.missingMetadata) throw err;
      }
    }
    const file = await music.prepare(
      dir,
      t,
      "mp3",
      (p) => {
        const progress =
          p.stage === "fetch"
            ? Math.round(
                85 *
                  (p.bytes / (p.total || p.estimate) || p.part / p.parts || 0),
              )
            : p.stage === "encode"
              ? 86 +
                Math.round(
                  (10 * p.ms) / (t.duration || t.estimatedMs || 300000),
                )
              : p.stage === "tagging"
                ? 97
                : 1;
        const value = Math.min(
          p.stage === "fetch" ? 85 : 98,
          Math.max(progress, t.progress),
        );
        if (!Number.isFinite(value) || value <= t.progress) return;
        t.progress = value;
        io.to(r.code).emit("progress", t.id, t.progress);
      },
      r.controller.signal,
    );
    const analysis = path.join(dir, "analysis.pcm");
    const durationMs = (await fs.stat(analysis)).size / 2;
    if (!durationMs) throw Error("No audio samples");
    t.longSet = durationMs >= 900000;
    t.estimatedMs = durationMs;
    if (!t.longSet) await fs.unlink(analysis).catch(() => {});
    r.files.set(t.id, file);
    t.loaded = true;
    t.progress = 99;
  } catch (e) {
    console.warn(e.message.slice(-350));
    t.failed = true;
    t.error = music.failureMessage(e, t.source);
  } finally {
    jobs--;
    waiting.shift()?.();
    sync(r);
  }
}
app.get(["/audio/:code/:id", "/analysis/:code/:id"], (req, res) => {
  let r = rooms.get(req.params.code),
    file = r?.files.get(req.params.id);
  if (!file || req.headers.authorization !== r.host) return res.sendStatus(403);
  if (req.path.startsWith("/analysis/")) {
    if (!r.items[req.params.id].longSet) return res.sendStatus(404);
    return res.sendFile(path.join(path.dirname(file), "analysis.pcm"));
  }
  res.sendFile(file);
});
io.on("connection", (s) => {
  let r,
    user,
    busy = false,
    searches = 0;
  s.on("enter", async (data = {}, reply) => {
    if (!data || r || busy || typeof reply !== "function") return;
    busy = true;
    let code = clean(data.code, 6).toUpperCase(),
      token = clean(data.token);
    if (data.create) {
      do {
        code = randomInt(100000, 1000000).toString();
      } while (rooms.has(code));
      token = uuid();
      const link = origin + "/?party=" + code;
      r = {
        code,
        link,
        host: token,
        users: new Map(),

        guests: new Map(),
        items: Object.create(null),
        queue: [],
        files: new Map(),
        dirs: new Map(),
        controller: new AbortController(),
        now: null,
        pos: 0,
        mix: null,
        playing: false,
        qr: await qr.toDataURL(link, { width: 320, margin: 1 }),
      };
      rooms.set(code, r);
    } else r = rooms.get(code);
    busy = false;
    if (!r)
      return reply({ error: "Party not found. Check the six-digit code." });
    if (!s.connected) return;
    const guestKey = clean(data.guestKey, 64);
    const previousGuest = r.guests.get(guestKey);
    const guestId =
      token === r.host
        ? "host"
        : previousGuest &&
            !Array.from(r.users.values()).some(
              (u) => u.guestId === previousGuest,
            )
          ? previousGuest
          : uuid();
    const secret = guestId === previousGuest ? guestKey : uuid();
    if (token !== r.host) r.guests.set(secret, guestId);
    user = {
      avatar: validAvatar(data.avatar)
        ? data.avatar
        : token === r.host
          ? "👽"
          : "🎧",
      guestId,
      name: clean(data.name, 24) || "Guest",
      host: token === r.host,
      id: s.id,
    };
    if (user.host) {
      const previous = [...r.users.values()].find((m) => m.host);
      if (previous) io.sockets.sockets.get(previous.id)?.disconnect(true);
      clearTimeout(r.offlineTimer);
    }
    r.users.set(s.id, user);
    s.join(code);
    reply({
      code,
      avatar: user.avatar,
      token: user.host ? token : null,
      guestKey: user.host ? null : secret,
      guestId,
    });
    sync(r);
  });
  s.on("refresh", (reply) => {
    if (!user || typeof reply !== "function") return;
    sync(r);
    reply(true);
  });
  s.on("search", async (q, source, reply) => {
    if (
      !user ||
      typeof reply !== "function" ||
      !Object.hasOwn(valid, source) ||
      !clean(q)
    )
      return;
    if (searches >= 4) return reply(null);
    searches++;
    try {
      q = clean(q, 150);
      const rows =
        source === "SoundCloud"
          ? await music.catalog("search", q)
          : JSON.parse(
              (
                await exec(music.python, ["bridge/youtube.py", q], {
                  env: music.env,
                  timeout: 45000,
                  windowsHide: true,
                })
              ).stdout,
            );
      reply(
        rows
          .filter((t) => valid[source].test(t.url) && !t.unavailable)
          .map((t) => ({ ...t, source })),
      );
    } catch {
      reply(null);
    } finally {
      searches--;
    }
  });
  s.on("add", (x = {}, enqueue = true) => {
    if (!user || !x || Object.keys(r.items).length >= 150) return;
    const source = clean(x.source),
      url = clean(x.url, 500),
      local = ["File", "Demo"].includes(source);
    if (
      local
        ? !user.host
        : !Object.hasOwn(valid, source) || !valid[source].test(url)
    )
      return;
    if (!local && Object.values(r.items).some((t) => t.url === url)) return;
    const id = uuid(),
      t = (r.items[id] = {
        id,
        title: clean(x.title, 160),
        artist: clean(x.artist, 90),
        source,
        url,
        cover: /^https:\/\/(i\d+\.sndcdn\.com|i\.ytimg\.com)\//.test(x.cover)
          ? clean(x.cover, 400)
          : "",
        by: user.name,
        byId: user.guestId,
        byAvatar: user.avatar,
        estimatedMs:
          Number.isFinite(x.duration) && x.duration > 0 ? x.duration : 0,
        added: Date.now(),
        progress: 0,
        start: 0,
        loaded: local,
      });
    if (enqueue) r.queue.push(id);
    sync(r);
    if (!local) download(r, t);
  });
  s.on("action", (a = {}) => {
    if (!user) return;
    if (!a || typeof a !== "object") return;
    const t = r.items[a.id],
      index = r.queue.indexOf(a.id),
      locked = r.mix && index === 0;
    switch (a.type) {
      case "rename":
        user.name = clean(a.name, 24) || user.name;
        if (validAvatar(a.avatar)) user.avatar = a.avatar;
        for (const track of Object.values(r.items)) {
          if (track.byId === user.guestId) {
            track.by = user.name;
            track.byAvatar = user.avatar;
          }
          if (track.queuedId === user.guestId) {
            track.queuedBy = user.name;
            track.queuedAvatar = user.avatar;
          }
        }
        break;
      case "retry":
        if (!t?.failed || !valid[t.source]) return;
        t.failed = false;
        t.error = "";
        t.progress = t.loaded ? 99 : 0;
        if (!t.loaded) download(r, t);
        break;
      case "queue":
        if (!t || index >= 0 || t.id === r.now) return;
        t.queuedBy = user.name;
        t.queuedId = user.guestId;
        t.queuedAvatar = user.avatar;
        t.added = Date.now();
        r.queue.push(t.id);
        break;
      case "move":
        if (
          !t?.ready ||
          index < 0 ||
          locked ||
          !Number.isInteger(a.to) ||
          a.to < (r.mix ? 1 : 0) ||
          a.to >= r.queue.length ||
          !r.items[r.queue[a.to]].ready
        )
          return;
        r.queue.splice(index, 1);
        r.queue.splice(a.to, 0, t.id);
        break;
      case "remove":
        if (index < 0 || locked) return;
        r.queue.splice(index, 1);
        break;
      case "trim":
        if (
          !t?.ready ||
          index < 0 ||
          locked ||
          !Number.isFinite(a.start) ||
          !Number.isFinite(a.end) ||
          a.start < 0 ||
          a.end > t.duration ||
          a.end - a.start < 1
        )
          return;
        t.start = a.start;
        t.end = a.end;
        break;
      default:
        if (!user.host) return;
        switch (a.type) {
          case "ready":
            if (
              !t ||
              !Array.isArray(a.wave) ||
              a.wave.length !== 600 ||
              !Number.isFinite(a.duration)
            )
              return;
            Object.assign(t, {
              ready: true,
              failed: false,
              progress: 100,
              wave: a.wave,
              duration: a.duration,
              end: Math.min(t.end ?? a.duration, a.duration),
              bpm: a.bpm,
              drops: a.drops,
            });
            break;
          case "failed":
            if (t) {
              t.failed = true;
              t.ready = false;
              t.error = "Cannot decode audio";
            }
            break;
          case "clock":
            if (a.id !== r.now) return;
            r.pos = a.pos;
            if (r.playing !== a.playing) {
              r.playing = a.playing;
              updatePower();
            }
            r.mix = a.mix;
            s.to(r.code).emit("clock", a);
            return;
          case "advance":
            if (a.id !== r.now) return;
            r.now = null;
            r.playing = false;
            r.mix = null;
            promote(r);
            if (r.now) {
              r.pos = a.pos ?? r.pos;
              r.playing = a.playing;
            }
            break;
          default:
            return;
        }
    }
    promote(r);
    sync(r);
  });
  s.on("disconnect", () => {
    if (!user) return;
    r.users.delete(s.id);
    if (user.host) {
      r.offlineTimer = setTimeout(() => {
        r.playing = false;
        r.mix = null;
        sync(r);
      }, 90000).unref();
    }
    sync(r);
    setTimeout(() => {
      if (!r.users.size && rooms.get(r.code) === r) {
        rooms.delete(r.code);
        r.controller.abort();
        for (const dir of r.dirs.values())
          fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    }, 1800000).unref();
  });
});
prepareClient().then(() => {
  http.listen(port, "0.0.0.0", () => console.log("AlienDJ", origin));
});
function openBrowser() {
  if (!process.argv.includes("--open")) return;
  const url = "http://localhost:" + port;
  const opener =
    process.platform === "win32"
      ? "explorer.exe"
      : process.platform === "darwin"
        ? "open"
        : "xdg-open";
  const child = require("child_process").spawn(opener, [url], {
    windowsHide: true,
    stdio: "ignore",
    detached: true,
  });
  child.on("error", () => console.log("Open " + url + " in your browser."));
  child.unref();
}
http.on("listening", openBrowser);
http.on("error", (e) => {
  if (e.code === "EADDRINUSE" && process.argv.includes("--open")) {
    openBrowser();
    process.exit(0);
  } else throw e;
});
