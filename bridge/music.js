const fs = require("node:fs/promises");
const path = require("node:path");

const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
function run(command, args, options, onLine) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      ...options,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let error = "";
    child.stderr.on("data", (chunk) => {
      error = (error + chunk).slice(-1000);
    });
    createInterface({ input: child.stdout }).on("line", onLine);
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(Error(error || "Audio process stopped")),
    );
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
  fail("Couldn’t find this track. Check the link or use its full public URL.");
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
      "100M",
      "--quiet",
      "--no-warnings",
      "--no-cache-dir",
      "--progress",
      "--newline",
      "--progress-delta",
      "0.3",
      "--no-simulate",
      "--print",
      "before_dl:SOURCE %(acodec)s %(abr)s",
      "--progress-template",
      "download:BYTES %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(progress.speed)s %(progress.eta)s %(progress.fragment_index)s %(progress.fragment_count)s",
      ...(path.isAbsolute(ffmpeg) ? ["--ffmpeg-location", ffmpeg] : []),
      "-f",
      "bestaudio/best",
      "-o",
      "source.%(ext)s",
      track.url,
    ],
    { cwd: dir, signal, env, timeout: 240000 },
    (line) => {
      const [key, ...values] = line.trim().split(/\s+/);
      if (key === "SOURCE")
        report({ stage: "source", codec: values[0], rate: Number(values[1]) });
      if (key === "BYTES") {
        const [bytes, total, estimate, speed, eta, part, parts] =
          values.map(Number);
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
  const source = (await fs.readdir(dir)).find((f) => /^source\.\w+$/.test(f));
  if (!source) throw Error("Missing audio");
  const options = {
    mp3: ["-c:a", "libmp3lame", "-q:a", "2"],
    wav: ["-c:a", "pcm_s16le"],
    m4a: ["-c:a", source.endsWith(".m4a") ? "copy" : "aac"],
  };
  report({ stage: "encode", ms: 0 });
  await run(
    ffmpeg,
    [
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
    ],
    { cwd: dir, signal, timeout: 180000 },
    (line) => {
      if (line.startsWith("out_time_us="))
        report({ stage: "encode", ms: Number(line.split("=")[1]) / 1000 });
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
  return path.join(dir, "audio." + format);
}
module.exports = { catalog, prepare, resolveTrack, env, python };
