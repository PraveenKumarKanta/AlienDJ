import {
  createIcons,
  Plus,
  ArrowRight,
  LogIn,
  CircleHelp,
  X,
  Users,
  QrCode,
  Copy,
  Music2,
  Disc3,
  Play,
  Pause,
  SkipForward,
  GripVertical,
  AudioLines,
  Search,
  Scissors,
  Check,
  Trash2,
  ArrowLeft,
  Download,
  Upload,
  ChevronLeft,
  ChevronRight,
  Minus,
  ArrowUp,
  ArrowDown,
  Radio,
  UserRound,
  Headphones,
  LogOut,
  SlidersHorizontal,
} from "lucide";
import { paintAwake, toggleAwake } from "./awake";
import {
  Hexagon,
  Speaker,
  Waves,
  Component,
  Moon,
  Sun,
  RefreshCw,
  Monitor,
} from "lucide";
import { picker, attachPicker } from "./avatars";
import { analyze, plan, Deck, demo, autoPlan } from "./audio";
const icons = {
  Classic: [
    ...Hexagon,
    ["path", { d: "M12 7v10M7.67 9.5l8.66 5M7.67 14.5l8.66-5" }],
  ],
  Speaker,
  Waves,
  Component,
  Monitor,
  Moon,
  Sun,

  RefreshCw,
  Plus,
  ArrowRight,
  LogIn,
  CircleHelp,
  X,
  Users,
  QrCode,
  Copy,
  Music2,
  Disc3,
  Play,
  Pause,
  SkipForward,
  GripVertical,
  AudioLines,
  Search,
  Scissors,
  Check,
  Trash2,
  ArrowLeft,
  Download,
  Upload,
  ChevronLeft,
  ChevronRight,
  Minus,
  ArrowUp,
  ArrowDown,
  Radio,
  UserRound,
  Headphones,
  LogOut,
  SlidersHorizontal,
};
const $ = (q) => document.querySelector(q),
  main = $("main"),
  nav = $("nav"),
  dialog = $("dialog"),
  socket = io(),
  icon = (name) => '<i data-lucide="' + name + '"></i>',
  paint = () => createIcons({ icons }),
  esc = (x) =>
    String(x ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
const button = (act, ic, label = "", cls = "", attrs = "") =>
  `<button data-act="${act}" class="${cls}" ${attrs}>${ic ? icon(ic) : ""}${label}</button>`;
const ib = (act, ic, title) =>
  button(
    act,
    ic,
    "",
    "icon",
    'aria-label="' + title + '" title="' + title + '"',
  );
const time = (x) =>
  Math.floor(x / 60) + ":" + String(Math.floor(x % 60)).padStart(2, "0");
import { visualize, readCover } from "./visualizer";
import { spectrum, configure, startOutput, media } from "./media";
let joined = false,
  replaying = false;
const offlineAdvances = [],
  reports = new Map();
const action = (type, id, more = {}) =>
  socket.emit("action", { type, id, ...more });
let state,
  host = false,
  name = localStorage.djName || "",
  page = "player",
  me,
  ctx,
  deck,
  incoming,
  pending,
  delay = 0,
  source = "YouTube",
  showSaved = false,
  libraryQuery = "",
  results = [],
  query = "",
  message = "",
  serial = 0,
  drag,
  preview;
let syncing = false;
const dark = () => document.documentElement.classList.contains("dark");
document.documentElement.classList.toggle(
  "dark",
  localStorage.djTheme === "dark",
);
const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
function preferredVisualizer() {
  if (localStorage.djVisualizer === "off" || motionPreference.matches)
    return "off";
  return ["classic", "geometric"].includes(localStorage.djVisualizer)
    ? localStorage.djVisualizer
    : "liquid";
}
const preferredWoofer = () =>
  !motionPreference.matches && localStorage.djWoofer === "on";
let visualMode = preferredVisualizer(),
  woofer = preferredWoofer();
motionPreference.addEventListener("change", () => {
  visualMode = preferredVisualizer();
  woofer = preferredWoofer();
  if (host && state) render();
});
function visualizerButtons() {
  return [
    ["liquid", "Waves", "Liquid"],
    ["geometric", "Component", "Geometric"],
    ["classic", "Classic", "Classic"],
    ["woofer", "Speaker", "Bass woofer"],
  ]
    .map(([mode, symbol, label]) => {
      const active = mode === "woofer" ? woofer : visualMode === mode;
      return button(
        "visualizer",
        symbol,
        "",
        "icon",
        `data-mode="${mode}" aria-label="${label} visualizer" aria-pressed="${active}" title="${active ? "Turn off" : "Turn on"} ${label} visualizer"`,
      );
    })
    .join("");
}
const themeButton = () =>
  ib("theme", dark() ? "Sun" : "Moon", dark() ? "Light mode" : "Dark mode");
const buffers = new Map(),
  files = new Map(),
  analysis = new Map(),
  loading = new Set();
function notify(msg) {
  $("#toast").textContent = msg;
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => ($("#toast").textContent = ""), 3700);
}
function modal(title, content) {
  dialog.innerHTML =
    ib("close", "X", "Close") + "<h2>" + title + "</h2>" + content;
  paint();
  dialog.showModal();
}
dialog.onclose = () => {
  preview?.stop();
  preview = null;
};
function home() {
  nav.innerHTML =
    themeButton() + button("help", "CircleHelp", "How it works", "help");
  main.innerHTML = `<section class="home"><img src="/dj.svg" alt="Alien DJ mixing vinyl"><h1>Let’s party<span>.</span></h1><p>Create a party or join one to start mixing.</p><div class="choices">${button("create", "Plus", "Create a party", "big primary")}${button("join", "LogIn", "Join a party", "big")}</div></section>`;
  paint();
}
function form(create, code = "") {
  modal(
    create ? "Create a party" : "Join a party",
    `<form>${picker()}<label>Your name<input name="nickname" autocomplete="nickname" maxlength="24" placeholder="DJ name" value="${esc(name)}" required></label>${create ? "" : '<label>Party code<input name="party" inputmode="numeric" placeholder="6-digit code" pattern="[0-9]{6}" maxlength="6" required value="' + esc(code) + '"></label>'}<p class="error"></p>${button("submit", "ArrowRight", create ? "Create party" : "Join party", "primary big")}</form>`,
  );
  attachPicker(localStorage.djAvatar || (create ? "👽" : "🎧"));
  $("form").onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    name = f.nickname.value.trim();
    if (!name) return;

    localStorage.djName = name;
    const avatar = (localStorage.djAvatar = $("#avatarChoice").textContent);
    enter({ name, avatar, create, code: f.party?.value });
  };
}
function enter(opts) {
  socket.emit("enter", opts, (res) => {
    if (res.error) {
      if ($(".error")) $(".error").textContent = res.error;
      else {
        sessionStorage.removeItem("party");
        location.replace("/");
      }
      return;
    }
    host = !!res.token;
    joined = true;
    $("#toast").textContent = "";
    if (!host && deck) {
      stop();
      media(null, false, 0);
    }
    me = {
      code: res.code,
      token: res.token,
      name,
      guestKey: res.guestKey,
      guestId: res.guestId,
      avatar: res.avatar,
    };

    sessionStorage.party = JSON.stringify(me);
    history.replaceState(null, "", "/?party=" + res.code);
    dialog.close();
    if (opts.create) setTimeout(invite, 100);
  });
}
function invite() {
  if (!state) return;
  modal(
    "Invite friends",
    `<div class="invite"><p>Scan on the same Wi-Fi to join</p><img src="${state.qr}" alt="Party QR code"><small>PARTY CODE</small><strong>${state.code}</strong>${button("copy", "Copy", "Copy invite link", "big primary")}<p>${esc(state.link)}</p></div>`,
  );
}
home();
socket.on("connect", () => {
  if (me) return enter(me);
  const code = new URLSearchParams(location.search).get("party"),
    saved = JSON.parse(sessionStorage.party || "null");
  if (saved && saved.code === code) {
    name = saved.name;
    enter(saved);
  } else if (code) form(false, code);
});
socket.on("disconnect", (reason) => {
  joined = false;
  advancing = false;
  replaying = false;
  if (host && reason === "io server disconnect") {
    stop();
    media(null, false, 0);
    sessionStorage.removeItem("party");
    me = null;
    host = false;
    location.replace("/");
    return;
  }
  if (me && !host && state) render();
  if (me && !syncing) notify("Disconnected. Reconnecting…");
});
const current = () => state.items[state.now],
  next = () => state.items[state.queue[0]];
socket.on("state", (s) => {
  // After a network interruption reconcile each completed transition in order.
  if (host && offlineAdvances.length) {
    while (offlineAdvances.length && offlineAdvances[0].id !== s.now) {
      offlineAdvances.shift();
      replaying = false;
    }
    if (offlineAdvances.length) {
      if (!replaying) {
        replaying = true;
        action("advance", s.now, offlineAdvances[0]);
      }
      return;
    }
    replaying = false;
  }
  if (host && reports.size) {
    for (const [id, a] of reports) action("ready", id, a);
    reports.clear();
  }
  const changed = state?.now !== s.now;
  state = s;
  if (syncing) {
    syncing = false;
    notify(s.online ? "Synced with host" : "Connected to party · Host offline");
  }

  if (host) {
    if (changed) {
      if (incoming && incoming.id === s.now) {
        deck?.stop();
        deck = incoming;
        incoming = null;
        pending = null;
      } else stop();
      if (s.playing && s.now && !deck && buffers.has(s.now)) play(s.pos);
    }
    if (
      pending?.automatic &&
      (incoming.id !== next()?.id ||
        pending.trim !== [next()?.start, next()?.end].join())
    )
      cancelAutomatic();
    if (deck) {
      state.playing = true;
      state.pos = deck.pos;
      state.mix = activeMix();
    } else if (!s.playing) media(current(), false, s.pos);
    else if (!changed && s.now) broadcast();
    for (const t of Object.values(s.items))
      if (t.loaded && !t.failed && !buffers.has(t.id) && !loading.has(t.id))
        load(t);
  }
  if (!drag) render();
});
socket.on("clock", (a) => {
  if (state.now !== a.id) return;

  const change = state.playing !== a.playing || !!state.mix !== !!a.mix;
  Object.assign(state, { pos: a.pos, playing: a.playing, mix: a.mix });
  if (change) render();
  else tick();
});
socket.on("progress", (id, v) => {
  if (state.items[id]) state.items[id].progress = v;
  document.querySelectorAll('[data-progress="' + id + '"]').forEach((el) => {
    el.textContent = v + "%";
    el.style.setProperty("--value", v + "%");
  });
});
function context() {
  if (!ctx) {
    ctx = new AudioContext();
    configure(ctx, {
      play: () => {
        if (host && current()) {
          if (!deck) play(state.pos);
          else startOutput(ctx);
        }
      },
      pause: pausePlayback,
      nexttrack: skipTrack,
      seekto: ({ seekTime }) => {
        if (host && current() && Number.isFinite(seekTime)) {
          const pos = Math.min(
            current().end - 0.05,
            current().start + Math.max(0, seekTime),
          );
          if (deck) play(pos);
          else {
            state.pos = pos;
            broadcast();
            tick();
          }
        }
      },
    });
  }
  return ctx;
}
async function hostFile(endpoint, id) {
  const response = await fetch("/" + endpoint + "/" + state.code + "/" + id, {
    headers: { authorization: me.token },
  });
  if (!response.ok)
    throw Error("Host file unavailable (" + response.status + ")");
  return response;
}
async function load(t) {
  loading.add(t.id);
  try {
    const c = context();
    let data, summary;
    if (t.source === "Demo") data = demo(c, Number(t.url));
    else {
      const file =
        t.source === "File"
          ? files.get(t.url)
          : await (await hostFile("audio", t.id)).blob();
      if (t.source !== "YouTube") readCover(t.id, file);
      if (t.longSet) {
        const samples = new Int16Array(
          await (await hostFile("analysis", t.id)).arrayBuffer(),
        );
        // One 16-bit mono sample per millisecond, independent of playback quality.
        summary = analyze(
          {
            duration: samples.length / 1000,
            sampleRate: 1000,
            getChannelData: () => samples,
          },
          32768,
        );
        data = file;
      } else data = await c.decodeAudioData(await file.arrayBuffer());
    }
    const a = summary ?? analyze(data);
    buffers.set(t.id, data);
    analysis.set(t.id, a);
    if (joined) action("ready", t.id, a);
    else reports.set(t.id, a);
  } catch (e) {
    console.warn(e);
    action("failed", t.id);
  } finally {
    loading.delete(t.id);
  }
}
function stop() {
  deck?.stop();
  incoming?.stop();
  deck = incoming = pending = null;
}
function pausePlayback() {
  if (!host || !deck) return;
  state.pos = deck.pos;
  stop();
  broadcast();
  render();
}
function skipTrack() {
  if (!host || !current()) return;
  if (incoming) {
    incoming.stop();
    incoming = null;
    pending = null;
  }
  advance();
}
function activeMix() {
  return pending?.automatic && deck.pos < pending.at ? null : pending;
}
function cancelAutomatic() {
  if (!pending?.automatic || deck.pos >= pending.at) return;
  incoming.stop();
  incoming = pending = null;
  deck.cancelFade();
}
function broadcast() {
  state.playing = !!deck;
  state.pos = deck?.pos ?? state.pos;
  state.mix = activeMix();
  media(current(), !!deck, state.pos);
  if (!joined || offlineAdvances.length) return;
  action("clock", state.now, {
    pos: state.pos,
    playing: state.playing,
    mix: state.mix,
  });
}
function play(pos) {
  if (!buffers.has(state.now)) return notify("Preparing audio…");
  stop();
  const output = startOutput(ctx);

  deck = new Deck(ctx, buffers.get(state.now), pos, ctx.currentTime, output);
  broadcast();
  render();
}
function schedule(seconds, automatic = false, blendSeconds = 16) {
  cancelAutomatic();
  if (pending) return;
  const t = current(),
    n = next();
  if (!t || !n?.ready || !buffers.has(n.id))
    return notify("Add a ready track to the queue first.");
  if (!deck) play(state.pos);
  if (!deck) return;
  const p = automatic
    ? autoPlan(t, { ...analysis.get(n.id), ...n }, deck.pos)
    : plan(
        { ...t, ...analysis.get(t.id) },
        { ...analysis.get(n.id), ...n },
        Math.min(t.end - 0.25, deck.pos + seconds),
        deck.pos,
        blendSeconds,
      );
  const when = ctx.currentTime + Math.max(0, p.at - deck.pos);
  incoming = new Deck(ctx, buffers.get(n.id), p.start, when, spectrum);
  incoming.id = n.id;
  incoming.fade(true, when, p.length);
  deck.fade(false, when, p.length);
  pending = {
    at: p.at,
    end: p.at + p.length,
    start: p.start,
    automatic,
    trim: [n.start, n.end].join(),
  };
  broadcast();
  render();
}
let advancing = false;
function advance() {
  if (advancing) return;
  advancing = true;
  const playing = !!deck;
  if (!incoming) stop();
  const step = { id: state.now, pos: incoming?.pos, playing };
  if (joined && !offlineAdvances.length) action("advance", state.now, step);
  else {
    offlineAdvances.push(step);
    if (next()?.ready && buffers.has(next().id)) {
      state.now = state.queue.shift();
      state.pos = step.pos ?? current().start;
      if (incoming) {
        deck.stop();
        deck = incoming;
        incoming = pending = null;
      } else if (playing) play(state.pos);
    } else {
      stop();
      state.now = null;
    }
    advancing = false;
    broadcast();
    render();
  }
}
socket.on("state", () => (advancing = false));
function pulse() {
  if (!host || !deck || !current() || advancing) return;
  if (deck.audio?.ended || deck.pos >= (pending?.end ?? current().end))
    return advance();
  if (
    !pending &&
    next()?.ready &&
    buffers.has(next().id) &&
    current().end - deck.pos > 0.025
  )
    schedule(0, true);
  broadcast();
  if (!document.hidden) tick();
}
setInterval(pulse, 120);
function restore() {
  if (!socket.connected && !socket.active) socket.connect();
  if (host && deck) {
    startOutput(ctx);
    pulse();
  }
  if (state) {
    render();
  }
}
document.addEventListener("visibilitychange", () =>
  document.hidden ? pulse() : restore(),
);
window.addEventListener("pageshow", restore);
window.addEventListener("online", restore);

function tick() {
  if (!current()) return;
  if ($("#elapsed")) $("#elapsed").textContent = time(state.pos);
  if ($("#mixtext") && host && pending && state.pos >= pending.at)
    $("#mixtext").parentElement.disabled = true;
  if ($("#mixtext"))
    $("#mixtext").textContent = state.mix
      ? state.pos < state.mix.at
        ? (host ? "Cancel · " : "Mix in ") + time(state.mix.at - state.pos)
        : "Mixing…"
      : "Mix now";
  for (const [sel, t, pos] of [
    ["#wave", current(), state.pos],
    [
      "#next",
      next(),
      state.mix
        ? state.mix.start + Math.max(0, state.pos - state.mix.at)
        : next()?.start,
    ],
  ]) {
    const el = $(sel);
    if (el && t?.ready) draw(el, t, t.start, t.end, pos);
  }
}
function draw(el, t, start, end, pos) {
  const w = (el.width = Math.round(el.clientWidth * 2)),
    h = (el.height = el.clientHeight * 2),
    c = el.getContext("2d");
  for (let x = 0; x < w; x += 6) {
    const sec = (x / w) * t.duration,
      v = t.wave[Math.floor((x / w) * 600)] * 0.009 * h;
    c.fillStyle =
      sec < start || sec > end
        ? dark()
          ? "#494254"
          : "#cdc7d8"
        : sec < pos
          ? dark()
            ? "#ac8aff"
            : "#7444f6"
          : dark()
            ? "#eee8ff"
            : "#231e30";
    c.fillRect(x, (h - v) / 2, 4, Math.max(3, v));
  }
  c.fillStyle = "#ff6538";
  c.fillRect((pos / t.duration) * w, 0, 4, h);
}
const progress = (t) =>
  `<small class="progress" data-progress="${t.id}" style="--value:${t.progress}%">${t.progress}%</small>`;
function durationLabel(ms) {
  if (!(ms > 0 && Number.isFinite(ms))) return "–:––";
  const seconds = Math.round(ms / 1000);
  return seconds >= 3600
    ? Math.floor(seconds / 3600) + ":" + time(seconds % 3600).padStart(5, "0")
    : time(seconds);
}
function info(t, duration) {
  return `<div class="cover">${t.cover ? '<img alt="" src="' + esc(t.cover) + '">' : icon("Disc3")}</div><div class="info"><b>${esc(t.title)}</b><small>${duration ? '<span class="duration">' + duration + "</span> · " : ""}${t.by ? '<span class="credit">' + esc(t.queuedAvatar || t.byAvatar) + " " + esc(t.queuedBy || t.by) + "</span> · " : ""}${esc(t.error || t.artist)}${t.queuedId && t.queuedId !== t.byId ? " · Saved by " + esc(t.byAvatar) + " " + esc(t.by) : ""}</small></div>`;
}
function syncGuest() {
  if (host || !me) return;
  syncing = true;
  notify("Reconnecting…");
  if (!socket.connected || !joined) {
    socket.disconnect().connect();
    return;
  }
  socket.timeout(2500).emit("refresh", (err, ok) => {
    if (!err && ok) return;
    if (syncing) socket.disconnect().connect();
  });
}
function guests() {
  const people = state.members.filter((m) => !m.host);
  return people.length
    ? '<button class="people" data-act="profile" aria-label="Party members">' +
        people
          .map(
            (m) =>
              '<span class="face" title="' +
              esc(m.name) +
              '" aria-label="' +
              esc(m.name) +
              '">' +
              esc(m.avatar) +
              "</span>",
          )
          .join("") +
        "</button>"
    : "";
}
function queueTime() {
  let seconds = 0,
    unknown = false;
  for (const id of state.queue) {
    const t = state.items[id];
    if (t.ready) seconds += t.end - t.start;
    else if (t.estimatedMs) seconds += t.estimatedMs / 1000;
    else unknown = true;
  }
  return (
    (seconds ? durationLabel(seconds * 1000) : "0:00") + (unknown ? " +" : "")
  );
}
function render() {
  document.body.classList.add("inside");
  if (host)
    visualize(
      current(),
      state.items[incoming?.id] || next(),
      spectrum,
      !!deck && (visualMode !== "off" || woofer),
      () =>
        pending && deck
          ? (deck.pos - pending.at) / (pending.end - pending.at)
          : 0,
      visualMode,
      woofer,
    );
  nav.innerHTML =
    (host ? visualizerButtons() : "") +
    themeButton() +
    button("invite", "QrCode", state.code, "help") +
    button("profile", "", esc(me.avatar), "avatar", 'aria-label="Profile"');
  if (page === "search") return library();
  const t = current(),
    n = next();
  main.innerHTML = `<div class="toolbar">${button("library", "Search", "MusicAlien", "pill")}<span>${icon("Users")}${state.members.length} · ${!joined ? "Disconnected" : !state.online ? "Host offline" : host ? "Hosting" : "Guest"}</span></div>
 <div class="grid"><section class="card"><h2>${icon("AudioLines")} Now Playing${host ? button("awake", "Monitor", "<span>Keep awake</span>", "awake") : ""}</h2>
 ${t ? `<div class="row">${info(t)}<small>${t.bpm} BPM</small></div><canvas id="wave"></canvas><div class="spread"><small id="elapsed"></small><small>${time(t.end)}</small></div>` : `<div class="empty"><img src="/dj.svg"><h3>${n ? "Preparing your first track" : "Your decks are ready"}</h3><p>${n ? "Playback unlocks after processing." : "Add music to get the party started."}</p>${button("library", "Plus", "Add music", "big primary")}</div>`}
 ${t ? `${host ? '<div class="controls">' : ""}${host ? button("play", state.playing ? "Pause" : "Play", "", "round", 'aria-label="Play or pause"') + ib("skip", "SkipForward", "Skip track") : ""}${host ? button("mix", "SlidersHorizontal", '<span id="mixtext">Mix now</span>', "big primary", !host || !n?.ready || (pending && deck.pos >= pending.at) ? "disabled" : "") : ""}${host ? "</div>" : ""}<div class="next"><div class="spread"><small>UP NEXT</small>${n?.ready ? '<small class="bpm ' + (Math.abs(n.bpm - t.bpm) <= t.bpm * 0.024 ? "match" : "") + '">' + n.bpm + " BPM</small>" : ""}</div>${n ? `<div class="row">${info(n)}${n.ready ? time(n.end - n.start) : n.failed ? "Failed" : progress(n)}</div>${n.ready ? '<canvas id="next"></canvas>' : ""}` : "<p>No track queued yet</p>"}</div>` : ""}</section>
 <div class="side"><div class="attendance">${guests()}${!host ? button("sync", "RefreshCw", "Sync", "sync") : ""}</div><section class="card queue"><h2>${icon("Music2")} Queue <small>${state.queue.length} · <span id="queueTime">${queueTime()}</span></small>${ib("library", "Plus", "Add music")}</h2>
 ${
   state.queue
     .map((id, i) => {
       const a = state.items[id],
         ready = a.ready && !(state.mix && i === 0);
       return `<div class="row item ${a.ready ? "" : "muted"}" data-id="${id}" data-act="${ready ? "trim" : ""}">${ready ? ib("drag", "GripVertical", "Drag to reorder") : ""}${info(a)}${a.ready ? "<small>" + time(a.end - a.start) + "</small>" : a.failed ? button("retry", "", "Retry") : progress(a)}${!(state.mix && i === 0) ? ib("remove", "X", "Remove") : ""}</div>`;
     })
     .join("") ||
   '<div class="empty">' +
     icon("Headphones") +
     "<h3>Queue is empty</h3><p>Tracks added by the party will appear here.</p></div>"
 }
 </section></div></div>`;
  paint();
  paintAwake();
  tick();
  if (host && t)
    $("#wave").onclick = (e) => {
      const { left, width } = e.currentTarget.getBoundingClientRect();
      const pos = Math.max(
        t.start,
        Math.min(t.end - 0.1, ((e.clientX - left) / width) * t.duration),
      );
      if (deck) play(pos);
      else {
        state.pos = pos;
        broadcast();
        tick();
      }
    };
}

function library() {
  if (!$("#query")) {
    main.innerHTML = `<section class="card library"><h2>${ib("back", "ArrowLeft", "Player")} MusicAlien</h2><div class="tabs">${["YouTube", "SoundCloud", "Party Library"].map((x) => button(x === "Party Library" ? "saved" : x, "", x)).join("")}</div><form id="search"><input id="query" value="${esc(query)}" placeholder="Search songs or artists" maxlength="150">${button("submit", "Search", "Search", "primary")}</form>
 ${host ? '<div class="extras">' + button("upload", "Upload", "Local audio") + button("demo", "Disc3", "Load demo set") + '<input type="file" id="file" accept="audio/*" multiple hidden></div>' : ""}
 <p id="permission">Only add music you have permission to download.</p><div id="results"></div></section>`;
    $("#search").onsubmit = (e) => {
      e.preventDefault();
      if (!showSaved) search();
    };
    $("#query").oninput = (e) => {
      if (!showSaved) return;
      libraryQuery = e.target.value;
      savedTracks();
    };
    if (host)
      $("#file").onchange = (e) => {
        for (const file of e.target.files) {
          const url = String(Math.random());
          files.set(url, file);
          socket.emit("add", {
            source: "File",
            title: file.name,
            artist: "Local audio",
            url,
          });
        }
        go("player");
      };
  }
  const active = showSaved ? "saved" : source;
  for (const tab of document.querySelectorAll(".tabs button")) {
    const selected = tab.dataset.act === active;
    tab.classList.toggle("active", selected);
    tab.setAttribute("aria-pressed", String(selected));
  }
  const input = $("#query");
  const placeholder = showSaved
    ? "Filter party tracks"
    : "Search songs or artists";
  input.placeholder = placeholder;
  input.setAttribute("aria-label", placeholder);
  $("#search button").hidden = showSaved;
  $("#permission").hidden = showSaved;
  if (showSaved) {
    input.value = libraryQuery;
    savedTracks();
    return;
  }
  $("#results").innerHTML =
    (message ? "<p>" + esc(message) + "</p>" : "") +
    results
      .map((x, i) => {
        const t = Object.values(state.items).find((t) => t.url === x.url),
          added = t && (state.queue.includes(t.id) || state.now === t.id);
        return `<div class="row item" data-index="${i}" data-id="${t?.id}"><span title="${x.source}" class="${x.source}">${x.source === "YouTube" ? '<svg viewBox="0 0 24 24"><rect x="1" y="5" width="22" height="14" rx="4" fill="red"/><path fill="white" d="M10 8v8l6-4Z"/></svg>' : '<svg viewBox="0 0 24 24"><path fill="#f60" d="M10 18V7a6 6 0 0 1 10 5 3 3 0 1 1 0 6ZM7 9h2v9H7zm-3 3h2v6H4zm-3 1h2v4H1z"/></svg>'}</span>${info(t || x, durationLabel(t?.ready ? t.duration * 1000 : x.duration))}${t?.failed ? button("retry", "", "Retry") : t && !t.ready ? progress(t) : ""}${added ? (t.ready ? '<b class="green">✓ Added</b>' : "") : (!t ? ib("download", "Download", "Download to party library") : "") + button(t ? "enqueue" : "add", "Plus", "Queue", "pill")}</div>`;
      })
      .join("");
  paint();
}
function savedTracks() {
  const filter = libraryQuery.trim().toLowerCase();
  const saved = Object.values(state.items).filter(
    (t) => t.id !== state.now && !state.queue.includes(t.id),
  );
  const matches = saved.filter((t) =>
    (t.title + " " + t.artist).toLowerCase().includes(filter),
  );
  $("#results").innerHTML = matches.length
    ? matches
        .map((t) => {
          const duration = durationLabel(
            t.ready ? t.duration * 1000 : t.estimatedMs,
          );
          return `<div class="row item" data-id="${t.id}">${info(t, duration)}${t.failed ? button("retry", "", "Retry") : t.ready ? "" : progress(t)}${button("enqueue", "Plus", "Queue")}</div>`;
        })
        .join("")
    : saved.length
      ? "<p>No matching tracks.</p>"
      : "<p>Played tracks and saved downloads will appear here when they’re out of the queue.</p>";
  paint();
}
async function search() {
  const id = ++serial;
  query = $("#query").value.trim();
  results = [];
  message = query ? "Searching…" : "";
  library();
  if (!query) return;
  const rows = await new Promise((ok) =>
    socket.timeout(48000).emit("search", query, source, (err, v) => ok(v)),
  );
  if (serial !== id) return;
  results = rows || [];
  message = !rows
    ? source + " unavailable. Try again."
    : rows.length
      ? ""
      : "No tracks found.";
  if (page === "search" && !showSaved) library();
}
function go(where) {
  page = where;
  main.innerHTML = "";
  render();
  scrollTo(0, 0);
}
function trim(t) {
  modal(
    "Trim track",
    `<h3>${esc(t.title)}</h3><canvas id="trim"></canvas><label>Start <output id="from"></output><input type="range" min="0" max="${t.duration}" step="0.01" value="${t.start}" id="start"></label><label>End <output id="to"></output><input type="range" min="0" max="${t.duration}" step="0.01" value="${t.end}" id="end"></label><div class="extras">${ib("up", "ArrowUp", "Move up")}${ib("down", "ArrowDown", "Move down")}${host ? button("preview", "Play", "Preview") : ""}</div>${button("confirm", "Check", "Confirm trim", "primary big")}`,
  );
  let start = $("#start"),
    end = $("#end");
  function update(e) {
    if (+end.value - +start.value < 1) {
      if (e?.target === start) start.value = +end.value - 1;
      else end.value = +start.value + 1;
    }
    $("#from").value = time(+start.value);
    $("#to").value = time(+end.value);
    draw($("#trim"), t, +start.value, +end.value, +start.value);
  }
  start.oninput = end.oninput = update;
  update();
  dialog.onclick = (e) => {
    const a = e.target.closest("button")?.dataset.act;
    if (a === "preview") {
      preview?.stop();
      context().resume();
      preview = new Deck(ctx, buffers.get(t.id), +start.value);
      preview.stopAfter(+end.value - +start.value);
      return;
    }
    if (a === "up" || a === "down")
      action("move", t.id, {
        to: state.queue.indexOf(t.id) + (a === "up" ? -1 : 1),
      });
    else if (a === "confirm")
      action("trim", t.id, { start: +start.value, end: +end.value });
    else return;
    dialog.close();
  };
  dialog.addEventListener("close", () => (dialog.onclick = null), {
    once: true,
  });
}
function mix() {
  delay = 0;
  modal(
    "Mix now",
    `<p>Start the blend in about</p><div class="timer">${ib("minDown", "Minus", "Subtract minute")}<b id="min">00</b>${ib("minUp", "Plus", "Add minute")} : ${ib("secDown", "Minus", "Subtract second")}<b id="sec">00</b>${ib("secUp", "Plus", "Add second")}</div><p>Minutes &nbsp; / &nbsp; Seconds · Adjusted to the beat</p><label>Blend length <output id="fadeTime">16 s</output><input type="range" min="4" max="60" step="1" value="16" id="fadeLength"></label><small>Limited by the audio remaining on both tracks.</small>${button("schedule", "AudioLines", "Start mix", "primary big")}`,
  );
  $("#fadeLength").oninput = (e) =>
    ($("#fadeTime").value = e.target.value + " s");
}
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const a = el.dataset.act,
    row = el.closest("[data-id]"),
    id = row?.dataset.id;
  switch (a) {
    case "visualizer":
      if (!host) return;
      if (el.dataset.mode === "woofer") {
        woofer = !woofer;
        localStorage.djWoofer = woofer ? "on" : "off";
      } else {
        visualMode = visualMode === el.dataset.mode ? "off" : el.dataset.mode;
        localStorage.djVisualizer = visualMode;
      }
      render();
      nav
        .querySelector(`[data-mode="${el.dataset.mode}"]`)
        .focus({ preventScroll: true });
      return;
    case "awake":
      return toggleAwake();
    case "theme":
      document.documentElement.classList.toggle("dark");
      localStorage.djTheme = dark() ? "dark" : "light";
      if (state) render();
      else home();
      return;
    case "sync":
      return syncGuest();
    case "create":
    case "join":
      return form(a === "create");
    case "close":
      return dialog.close();
    case "help":
      return modal(
        "How it works",
        "<h3>1. Create a party</h3><p>Use your computer as the host and connect your speakers. Keep this tab open.</p><h3>2. Invite friends</h3><p>Scan the QR code on the same Wi-Fi or open the host’s address and enter the code.</p><h3>3. Mix together</h3><p>Swipe right for MusicAlien. Everyone can add, reorder and trim queued tracks. The host controls playback and timed mixes.</p>",
      );
    case "invite":
      return invite();
    case "copy":
      try {
        await navigator.clipboard.writeText(state.link);
        notify("Link copied");
      } catch {
        prompt("Copy invite link", state.link);
      }
      return;
    case "profile":
      modal(
        "Party members",
        state.members
          .map(
            (m) =>
              "<p>" +
              esc(m.avatar) +
              " " +
              esc(m.name) +
              (m.host ? " · Host" : "") +
              "</p>",
          )
          .join("") +
          picker() +
          '<label>Your name<input id="name" maxlength="24" value="' +
          esc(name) +
          '"></label><div class="extras">' +
          button("save", "Check", "Save") +
          button("leave", "LogOut", "Leave party") +
          "</div>",
      );
      attachPicker(me.avatar);
      return;
    case "save":
      me.avatar = localStorage.djAvatar = $("#avatarChoice").textContent;
      name = $("#name").value.trim() || name;
      me.name = localStorage.djName = name;
      sessionStorage.party = JSON.stringify(me);
      action("rename", null, { name, avatar: me.avatar });
      return dialog.close();
    case "leave":
      sessionStorage.removeItem("party");
      location.replace("/");
      return;
    case "library":
      return go("search");
    case "back":
      return go("player");
    case "upload":
      return $("#file").click();
    case "demo":
      ["Orbital Bounce", "Satellite Rush", "Moon Walk"].forEach((title, i) =>
        socket.emit("add", {
          title,
          artist: "AlienDJ",
          source: "Demo",
          url: String(i),
        }),
      );
      return go("player");
    case "YouTube":
    case "SoundCloud":
      if (showSaved) $("#query").value = query;
      showSaved = false;
      if (source !== a) {
        source = a;
        return search();
      }
      return library();
    case "saved":
      if (!showSaved) query = $("#query").value;
      showSaved = true;
      return library();
    case "download":
    case "add":
      socket.emit("add", results[row.dataset.index], a === "add");
      return;
    case "enqueue":
      return action("queue", id);
    case "retry":
    case "remove":
      return action(a, id);
    case "trim":
      return trim(state.items[id]);
    case "play":
      if (deck) pausePlayback();
      else play(state.pos);
      return;
    case "skip":
      return skipTrack();
    case "mix":
      cancelAutomatic();
      if (pending) {
        if (deck.pos < pending.at) play(deck.pos);
        return;
      }
      return mix();
    case "schedule":
      dialog.close();
      return schedule(delay, false, Number($("#fadeLength").value));
    case "minDown":
    case "minUp":
    case "secDown":
    case "secUp":
      delay = Math.max(
        0,
        Math.min(
          Math.floor(current().end - state.pos - 1),
          delay + (a.startsWith("min") ? 60 : 1) * (a.endsWith("Up") ? 1 : -1),
        ),
      );
      $("#min").textContent = String(Math.floor(delay / 60)).padStart(2, "0");
      $("#sec").textContent = String(delay % 60).padStart(2, "0");
      return;
  }
});
let swipe;
document.addEventListener("pointerdown", (e) => {
  if (!state || dialog.open) return;
  const handle = e.target.closest('[data-act="drag"]');
  if (handle) {
    drag = handle.closest(".item");
    drag.classList.add("dragging");
    handle.setPointerCapture(e.pointerId);
  } else if (!e.target.closest("input,canvas")) swipe = [e.clientX, e.clientY];
});
document.addEventListener("pointermove", (e) => {
  if (!drag) return;
  if (e.clientY > innerHeight - 40) scrollBy(0, 14);
  else if (e.clientY < 45) scrollBy(0, -14);
  const over = document
    .elementFromPoint(e.clientX, e.clientY)
    ?.closest(".item");
  if (over && over !== drag && over.dataset.act === "trim") {
    const rows = [...$(".queue").querySelectorAll(".item")];
    over[rows.indexOf(over) > rows.indexOf(drag) ? "after" : "before"](drag);
  }
});
document.addEventListener("pointerup", (e) => {
  if (drag) {
    action("move", drag.dataset.id, {
      to: [...document.querySelectorAll(".queue .item")].indexOf(drag),
    });
    drag = null;
    render();
  } else if (swipe && Math.abs(e.clientY - swipe[1]) < 70) {
    const dx = e.clientX - swipe[0];
    if (dx > 85 && page === "player") go("search");
    else if (dx < -85 && page === "search") go("player");
  }
  swipe = null;
});
document.addEventListener("pointercancel", () => {
  swipe = null;
  if (drag) {
    drag = null;
    render();
  }
});
window.onresize = () => {
  if (state) tick();
};
