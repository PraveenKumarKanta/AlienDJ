import NoSleep from "nosleep.js";

// Only the host's playback calls setPlaying. A native screen lock belongs to
// the visible document and must be requested again after the page is hidden.
let enabled = localStorage.djKeepAwake !== "off",
  playing = false,
  lock,
  fallback,
  acquiring = false;
let status = "idle",
  generation = 0,
  pageActive = true;
const wanted = () => enabled && playing && !document.hidden && pageActive;
export function paintAwake() {
  const button = document.querySelector('[data-act="awake"]');
  if (!button) return;
  const labels = {
    idle: "Keep awake",
    requesting: "Requesting…",
    active: "Screen awake",
    fallback: "Keep awake · fallback",
    blocked: "Retry wake lock",
  };
  button.dataset.status = enabled ? status : "off";
  button.setAttribute("aria-pressed", String(enabled));
  button.querySelector("span").textContent = enabled
    ? labels[status]
    : "Keep awake";
  button.title = !enabled
    ? "Enable screen wake lock during playback"
    : status === "blocked"
      ? "The browser released or denied the screen lock. Tap to retry."
      : status === "fallback"
        ? "Using a muted video because this page does not support screen wake lock. Tap to turn off."
        : "Prevent automatic screen locking during playback. Tap to turn off.";
}
function update(value) {
  status = value;
  paintAwake();
}
function release() {
  generation++;
  const held = lock;
  lock = null;
  held?.release().catch(() => {});
  fallback?.disable();
  update("idle");
}
async function request() {
  if (!wanted() || acquiring || lock || fallback?.isEnabled) return;
  acquiring = true;
  const id = generation;
  update("requesting");
  try {
    if (navigator.wakeLock?.request) {
      const held = await navigator.wakeLock.request("screen");
      if (id !== generation || !wanted()) {
        await held.release();
        return;
      }
      if (held.released) {
        update("blocked");
        return;
      }
      lock = held;
      held.addEventListener(
        "release",
        () => {
          if (lock !== held) return;
          lock = null;
          update(wanted() ? "blocked" : "idle");
        },
        { once: true },
      );
      update("active");
    } else {
      // Plain HTTP on a LAN IP may not expose navigator.wakeLock.
      if (!fallback) {
        fallback = new NoSleep();
        const video = fallback.noSleepVideo;
        if (!video) throw Error("No inline video support");
        video.muted = true;
        video.disablePictureInPicture = true;
        video.addEventListener("pause", () => {
          if (video.paused && wanted() && status === "fallback") {
            fallback.disable();
            update("blocked");
          }
        });
      }
      await fallback.enable();
      if (id !== generation || !wanted()) {
        fallback.disable();
        return;
      }
      update("fallback");
    }
  } catch {
    if (id === generation) update(wanted() ? "blocked" : "idle");
  } finally {
    acquiring = false;
    if (id !== generation && wanted()) request();
  }
}
export function setPlaying(value) {
  if (playing === value) return;
  playing = value;
  if (playing) request();
  else release();
}
export function toggleAwake() {
  if (enabled && status === "blocked") {
    request();
    return;
  }
  enabled = !enabled;
  localStorage.djKeepAwake = enabled ? "on" : "off";
  if (enabled && playing) request();
  else release();
}
function refresh() {
  if (wanted()) request();
  else release();
}
document.addEventListener("visibilitychange", refresh);
window.addEventListener("pagehide", () => {
  pageActive = false;
  refresh();
});
window.addEventListener("pageshow", () => {
  pageActive = true;
  refresh();
});
