import { setPlaying } from "./awake";
export let spectrum;
let player,
  lastId,
  lastPosition,
  intended = false;
const session = navigator.mediaSession;
export function configure(ctx, controls) {
  try {
    if (navigator.audioSession) navigator.audioSession.type = "playback";
  } catch {}
  if (session)
    for (const [name, handler] of Object.entries(controls)) {
      try {
        session.setActionHandler(name, handler);
      } catch {}
    }
  spectrum = ctx.createAnalyser();
  spectrum.fftSize = 2048;
  spectrum.smoothingTimeConstant = 0.55;
  spectrum.connect(ctx.destination);
  if (
    !ctx.createMediaStreamDestination ||
    !("srcObject" in HTMLMediaElement.prototype)
  )
    return;
  try {
    const sink = ctx.createMediaStreamDestination();
    player = new Audio();
    player.setAttribute("playsinline", "");
    player.srcObject = sink.stream;
    document.body.append(player);
    spectrum.disconnect();
    spectrum.connect(sink);
    player.addEventListener("pause", () => {
      if (!player?.paused || !intended) return;
      // An OS interruption is distinct from an explicit MediaSession pause.
      // Freeze the decks if the media sink goes away so no music is skipped.
      if (document.hidden || ctx.state === "interrupted") {
        if (ctx.state === "running") ctx.suspend().catch(() => {});
        return;
      }
      controls.pause();
    });
  } catch {
    spectrum.disconnect();
    spectrum.connect(ctx.destination);
    player = null;
  }
}
export function startOutput(ctx) {
  ctx.resume().catch(() => {});
  if (player?.paused) {
    player.play().catch((err) => {
      if (err.name === "AbortError" || !player) return;
      spectrum.disconnect();
      spectrum.connect(ctx.destination);
      player = null;
    });
  }
  return spectrum;
}
export function media(t, playing, pos) {
  intended = playing;
  setPlaying(playing);
  if (!playing && player && !player.paused) player.pause();
  if (!session) return;
  try {
    if (lastId !== t?.id) {
      lastId = t?.id;
      session.metadata = t
        ? new MediaMetadata({
            title: t.title,
            artist: t.artist,
            album: "AlienDJ",
            artwork: t.cover ? [{ src: t.cover }] : [],
          })
        : null;
      lastPosition = null;
    }
    const mode = !t ? "none" : playing ? "playing" : "paused";
    if (session.playbackState !== mode) {
      session.playbackState = mode;
      lastPosition = null;
    }
    if (t && session.setPositionState && lastPosition !== Math.floor(pos)) {
      const duration = t.end - t.start;
      session.setPositionState({
        duration,
        playbackRate: 1,
        position: Math.max(0, Math.min(duration, pos - t.start)),
      });
      lastPosition = Math.floor(pos);
    }
  } catch {}
}
