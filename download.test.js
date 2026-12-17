// Run with the same ALIENDJ_PYTHON and ALIENDJ_FFMPEG as the server.
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { prepare, failureMessage } = require("./bridge/music");

test(
  "retry resumes interrupted audio and creates a compact long-set waveform",
  { timeout: 90000 },
  async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aliendj-resume-"));
    const file = path.join(dir, "fixture.mp3");
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    execFileSync(process.env.ALIENDJ_FFMPEG || "ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=110:sample_rate=16000:duration=905",
      "-b:a",
      "32k",
      file,
    ]);
    const size = fs.statSync(file).size;
    const first = new AbortController();
    let resumed = false;
    const server = http.createServer((req, res) => {
      const start = Number(req.headers.range?.match(/^bytes=(\d+)-/)?.[1] || 0);
      if (start > 0) resumed = true;
      res.writeHead(start ? 206 : 200, {
        "Content-Type": "audio/mpeg",
        "Content-Length": size - start,
        "Accept-Ranges": "bytes",
        ...(start
          ? { "Content-Range": `bytes ${start}-${size - 1}/${size}` }
          : {}),
      });
      const data = fs.createReadStream(file, { start, highWaterMark: 32768 });
      res.once("close", () => data.destroy());
      if (first.signal.aborted) data.pipe(res);
      else
        data
          .on("data", (chunk) => {
            res.write(chunk);
            data.pause();
            setTimeout(() => data.resume(), 30);
          })
          .on("end", () => res.end());
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => server.close());
    const track = {
      title: "Test",
      artist: "AlienDJ",
      url: `http://127.0.0.1:${server.address().port}/test.mp3`,
    };
    await assert.rejects(
      prepare(
        dir,
        track,
        "mp3",
        (p) => {
          if (p.bytes > 131072) first.abort();
        },
        first.signal,
      ),
      { name: "AbortError" },
    );
    assert.ok(fs.statSync(path.join(dir, "source.mp3.part")).size > 0);
    const output = await prepare(
      dir,
      track,
      "mp3",
      () => {},
      AbortSignal.timeout(60000),
    );
    assert.ok(resumed);
    assert.ok(fs.statSync(output).size > 0);
    const ms = fs.statSync(path.join(dir, "analysis.pcm")).size / 2;
    assert.ok(Math.abs(ms - 905000) < 150);
  },
);
test("distinguish provider refusals, storage and stalled downloads", () => {
  for (const [cause, hint] of [
    ["HTTP Error 403", /403/],
    ["Transfer stalled", /resume/],
    ["ENOSPC", /storage/],
    ["HTTP Error 429", /rate limit/],
  ])
    assert.match(failureMessage(Error(cause), "SoundCloud"), hint);
});
