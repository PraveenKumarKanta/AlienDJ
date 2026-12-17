const fs = require("node:fs/promises");
const path = require("node:path");

const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
function run(command, args, { idleMs, ...options }, onLine) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      ...options,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let error = "",
      stalled = false;
    const watchdog =
      idleMs &&
      setTimeout(() => {
        stalled = true;
        child.kill();
      }, idleMs);
    const progress = () => {
      if (!stalled) watchdog?.refresh();
    };
    child.stderr.on("data", (chunk) => {
      error = (error + chunk).slice(-1000);
    });
    createInterface({ input: child.stdout }).on("line", (line) =>
      onLine(line, progress),
    );
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(watchdog);
      if (stalled) reject(Error("Transfer stalled"));
      else if (code === 0) resolve();
      else reject(Error(error || "Audio process stopped"));
    });
  });
}
const python =
  process.env.ALIENDJ_PYTHON ||
  (process.platform === "win32" ? "python" : "python3");
const ffmpeg = process.env.ALIENDJ_FFMPEG || "ffmpeg";

const fail = (message) => {
  throw Object.assign(new Error(message), { friendly: true });
};
async function resolveTrack(link) {
  let url;
  try {
    url = new URL(link);
  } catch {
    fail("Paste a SoundCloud track link to get started.");
  }
  for (let i = 0; i < 5; i++) {
    if (
      ![
        "soundcloud.com",
        "www.soundcloud.com",
        "m.soundcloud.com",
        "on.soundcloud.com",
        "soundcloud.app.goo.gl",
      ].includes(url.hostname) ||
      url.port ||
      !/^https?:$/.test(url.protocol)
    )
      fail("Please use a SoundCloud track link.");
    url = new URL("https://" + url.hostname + url.pathname);
    if (/^(on\.|soundcloud\.app)/.test(url.hostname)) {
      const r = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(10000),
      });
      if (!r.headers.has("location")) break;
      url = new URL(r.headers.get("location"), url);
      continue;
    }
    if (!/^\/[\w-]+\/(?:sets\/)?[\w-]+\/?$/.test(url.pathname))
      fail("Use a public SoundCloud track or playlist link.");
    const canonical =
      "https://soundcloud.com" + url.pathname.replace(/\/$/, "");
    const r = await fetch(canonical, {
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
    });
    if (r.headers.has("location")) {
      url = new URL(r.headers.get("location"), canonical);
      continue;
    }
    const data = (await r.text())
      .split("window.__sc_hydration = ")[1]
      ?.split(";</script>")[0];
    const playlist = /^\/[\w-]+\/sets\//.test(url.pathname);
    const x =
      data &&
      JSON.parse(data).find(
        (x) => x.hydratable === (playlist ? "playlist" : "sound"),
      )?.data;
    if (!x) break;
    if (playlist) {
      if (!x.tracks?.length || x.sharing === "private")
        fail("No public tracks found in this playlist.");
      return {
        url: canonical,
        title: x.title,
        artist: x.user.username,
        cover: x.artwork_url,
        total: x.tracks.length,
        revision: require("node:crypto")
          .createHash("sha256")
          .update(JSON.stringify(x.tracks.map((t) => t.id)))
          .digest("hex"),
        entries: x.tracks.map((t, i) => ({
          url: t.permalink_url,
          id: t.id,
          title: t.title,
          number: i + 1,
          artist: t.user?.username,
          cover: t.artwork_url,
          duration: t.full_duration || t.duration,
          unavailable:
            ["BLOCK", "SNIP"].includes(t.policy) || t.streamable === false,
        })),
      };
    }
    // Original-file permissions and public playback are separate on SoundCloud.
    const streams = x.media?.transcodings || [];
    if (
      x.policy === "BLOCK" ||
      x.streamable === false ||
      x.sharing === "private"
    )
      fail(
        "This track is not publicly playable here. Check its availability on SoundCloud.",
      );
    if (
      x.policy === "SNIP" ||
      (streams.length && streams.every((s) => s.snipped))
    )
      fail(
        "SoundCloud only offers a preview of this track here. A full stream is required.",
      );
    const p = x.publisher_metadata || {};
    return {
      url: canonical,
      title: x.title,
      artist: p.artist || x.user.username,
      cover: x.artwork_url,
      duration: x.duration,
      date: (x.release_date || x.display_date || x.created_at)?.slice(0, 10),
      genre: x.genre,
      album: p.album_title,
      isrc: p.isrc,
      composer: p.writer_composer,
      number: parseInt(p.track_number) || undefined,
    };
  }
  throw Object.assign(
    Error(
      "Couldn’t find this track. Check the link or use its full public URL.",
    ),
    { friendly: true, missingMetadata: true },
  );
}
const env = {
  ...process.env,
  PYTHONNOUSERSITE: "1",
  PYTHONUTF8: "1",
  PYTHONUNBUFFERED: "1",
};
async function catalog(mode, value, signal) {
  let data;
  await run(
    python,
    [path.join(__dirname, "catalog.py"), mode, value],
    { env, signal, timeout: 45000 },
    (line) => {
      data = line;
    },
  );
  return JSON.parse(data);
}
async function artwork(dir, urls, signal) {
  for (const url of new Set(urls)) {
    if (!/^https:\/\/i\d+\.sndcdn\.com\//.test(url)) continue;
    for (const src of new Set([url.replace("-large.", "-t500x500."), url])) {
      signal.throwIfAborted();
      try {
        const r = await fetch(src, {
          redirect: "error",
          signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
        });
        if (!r.ok) continue;
        const image = Buffer.from(await r.arrayBuffer());
        if (![0xffd8, 0x8950].includes(image.readUInt16BE())) continue;
        await fs.writeFile(path.join(dir, "cover"), image);
        return true;
      } catch {}
    }
  }
  return false;
}
async function prepare(dir, track, format, report, signal) {
  report({ stage: "connect", track });
  let downloaded = 0,
    encoded = 0,
    source,
    tooLarge = false;
  await run(
    python,
    [
      "-m",
      "yt_dlp",
      "--ignore-config",
      "--no-playlist",
      "--js-runtimes",
      "node:" + process.execPath,
      "--max-filesize",
      "1G",
      "--match-filter",
      "!is_live",
      "--continue",
      "--part",
      "--socket-timeout",
      "30",
      "--retries",
      "10",
      "--fragment-retries",
      "10",
      "--extractor-retries",
      "3",
      "--retry-sleep",
      "http:exp=1:20",
      "--retry-sleep",
      "fragment:exp=1:20",
      "--abort-on-unavailable-fragments",
      "--quiet",
      "--no-cache-dir",
      "--progress",
      "--newline",
      "--progress-delta",
      "0.3",
      "--no-simulate",
      "--print",
      "before_dl:SOURCE %(acodec)s %(abr)s %(filesize)s",
      "--progress-template",
      "download:BYTES %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(progress.speed)s %(progress.eta)s %(progress.fragment_index)s %(progress.fragment_count)s",
      ...(path.isAbsolute(ffmpeg) ? ["--ffmpeg-location", ffmpeg] : []),
      "-f",
      "bestaudio/best",
      "-o",
      "source.%(ext)s",
      "--print",
      "after_move:COMPLETE %(filepath)s",
      track.url,
    ],
    { cwd: dir, signal, env, idleMs: 5 * 60_000 },
    (line, progress) => {
      const [key, ...values] = line.trim().split(/\s+/);
      if (key === "COMPLETE") source = path.basename(values.join(" "));
      if (key === "SOURCE") {
        tooLarge = Number(values[2]) > 1024 ** 3;
        report({ stage: "source", codec: values[0], rate: Number(values[1]) });
      }
      if (key === "BYTES") {
        const [bytes, total, estimate, speed, eta, part, parts] =
          values.map(Number);
        if (bytes > downloaded) {
          downloaded = bytes;
          progress();
        }
        report({
          stage: "fetch",
          bytes,
          total,
          estimate,
          speed,
          eta,
          part,
          parts,
        });
      }
    },
  );
  if (tooLarge) fail("Track exceeds 1 GiB limit");
  if (!source || !/^source\.\w+$/.test(source) || source.endsWith(".part"))
    throw Error("No completed audio file");
  const options = {
    mp3: ["-c:a", "libmp3lame", "-q:a", "2"],
    wav: ["-c:a", "pcm_s16le"],
    m4a: ["-c:a", source.endsWith(".m4a") ? "copy" : "aac"],
  };
  report({ stage: "encode", ms: 0 });
  await run(
    ffmpeg,
    [
      "-y",
      "-v",
      "error",
      "-progress",
      "pipe:1",
      "-i",
      source,
      "-vn",
      ...options[format],
      "-metadata",
      "title=" + track.title,
      "-metadata",
      "artist=" + track.artist,
      "audio." + format,
      // Compact mono waveform for long sets. Playback uses the full-quality MP3.
      "-map",
      "0:a:0",
      "-ac",
      "1",
      "-ar",
      "1000",
      "-f",
      "s16le",
      "analysis.pcm",
    ],
    { cwd: dir, signal, idleMs: 5 * 60_000 },
    (line, progress) => {
      if (!line.startsWith("out_time_us=")) return;
      const ms = Number(line.split("=")[1]) / 1000;
      if (ms > encoded) {
        encoded = ms;
        progress();
        report({ stage: "encode", ms });
      }
    },
  );
  report({ stage: "tagging" });
  const art = await artwork(dir, [track.cover, track.albumCover], signal);
  await fs.writeFile(path.join(dir, "meta.json"), JSON.stringify(track));
  await run(
    python,
    [path.join(__dirname, "tags.py"), format],
    { cwd: dir, env, signal, timeout: 60000 },
    () => {},
  );
  report({ stage: "tagged", art });
  await fs.unlink(path.join(dir, source)).catch(() => {});
  return path.join(dir, "audio." + format);
}
function failureMessage(e, source) {
  if (e.friendly) return e.message;
  const msg = e.message;
  if (/no space left|ENOSPC|disk full/i.test(msg)) return "Host storage full";
  if (/stalled|timed? out|connection reset|network is unreachable/i.test(msg))
    return "Connection interrupted. Retry to resume.";
  if (/429|too many requests/i.test(msg))
    return source + " rate limit. Retry later.";
  if (/sign in|not a bot|login required/i.test(msg))
    return source + " requires sign-in";
  if (/403|forbidden/i.test(msg)) return source + " denied download (403)";

  if (/max.filesize|larger than|max file size/i.test(msg))
    return "Track exceeds 1 GiB limit";
  if (/format is not available|no audio samples/i.test(msg))
    return "No playable audio";
  if (/unavailable|private video|not available/i.test(msg))
    return source + " track unavailable";
  return "Download failed. Retry or check the host log.";
}
module.exports = {
  failureMessage,
  catalog,
  prepare,
  resolveTrack,
  env,
  python,
};
