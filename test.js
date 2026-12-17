const { chromium } = require("playwright"),
  assert = require("node:assert");
(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const h = await b.newPage({
        viewport: { width: 1366, height: 850 },
        deviceScaleFactor: 0.75,
      }),
      g = await b.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    for (const p of [h, g]) {
      p.setDefaultTimeout(10000);
      p.on("pageerror", (e) => {
        errors.push(e);
        console.log(e);
      });
      p.on("console", (m) => {
        if (m.type() === "warning") console.log(m.text().slice(0, 120));
      });
    }
    const click = (p, a) =>
      p
        .locator('[data-act="' + a + '"]')
        .first()
        .click();
    await h.addInitScript(() => {
      const Native = window.WebSocket;
      window.WebSocket = class extends Native {
        constructor(...args) {
          super(...args);
          window.partySocket = this;
        }
      };
    });
    await h.goto(`http://localhost:${process.env.PORT || 3852}`);
    await h.waitForTimeout(300);
    const code = require("esbuild").buildSync({
      entryPoints: ["src/audio.js"],
      bundle: true,
      format: "iife",
      globalName: "engine",
      write: false,
    }).outputFiles[0].text;
    await h.addScriptTag({ content: code });
    const stats = await h.evaluate(async () => {
      const { analyze, demo, plan, Deck } = window.engine,
        rate = 44100,
        c = new OfflineAudioContext(1, rate * 21, rate);
      const a = demo(c, 0),
        b = demo(c, 1),
        from = analyze(a),
        to = analyze(b);
      const p = plan(
        { ...from, end: a.duration },
        { ...to, start: 0, end: b.duration },
        3,
      );
      const first = new Deck(c, a, 0),
        second = new Deck(c, b, p.start, p.at);
      first.fade(false, p.at, p.length);
      second.fade(true, p.at, p.length);
      const data = (await c.startRendering()).getChannelData(0);
      let peak = 0,
        minRms = Infinity;
      for (let i = 0; i < data.length; i += 4410) {
        let total = 0;
        for (const x of data.subarray(i, i + 4410)) {
          peak = Math.max(peak, Math.abs(x));
          total += x * x;
        }
        minRms = Math.min(minRms, Math.sqrt(total / 4410));
      }
      const auto = window.engine.autoPlan(
        { end: 60 },
        { ...to, start: 0, end: b.duration },
        5,
      );
      return { auto, peak, minRms, bpm: from.bpm, drops: from.drops.length };
    });
    console.log(stats);
    assert(
      Math.abs(stats.auto.length - 240 / 126) < 0.15 &&
        stats.auto.at + stats.auto.length === 60,
    );
    assert(
      stats.peak < 1 &&
        stats.minRms > 0.002 &&
        stats.drops > 0 &&
        Math.abs(stats.bpm - 120) < 2,
    );

    await h.screenshot({ path: "desktop.png" });
    await click(h, "create");
    await h.fill("[name=nickname]", "Nina");
    await click(h, "submit");
    await h.waitForSelector(".invite");
    const link = await h.locator(".invite p").last().innerText();
    await click(h, "close");
    await g.addInitScript(() => {
      const original = window.WebSocket;
      window.WebSocket = class extends original {
        constructor(...args) {
          super(...args);
          window.partySocket = this;
        }
      };
    });
    await g.goto(process.env.TEST_ORIGIN?new URL(link).href.replace(new URL(link).origin,process.env.TEST_ORIGIN):link);
    await g.fill("[name=nickname]", "Alex");
    await g.click(".selectedEmoji");
    await g.fill('[aria-label="Find emoji"]', "👩🏽‍🚀");
    await g.locator(".emojiGrid button").first().click();
    assert.equal(await g.locator("#avatarChoice").textContent(), "👩🏽‍🚀");
    await click(g, "submit");
    await click(h, "library");
    await click(h, "demo");
    await g.waitForSelector("#next");
    await g.waitForFunction(
      () => document.querySelector("#queueTime")?.textContent === "1:37",
    );
    assert.equal(await h.locator(".face").textContent(), "👩🏽‍🚀");
    assert.equal(await g.locator("audio").count(), 0);
    assert.equal(await g.locator("#visualizer").count(), 0);
    await h.waitForSelector("#visualizer");
    assert.equal(await g.locator('[data-act="visualizer"]').count(), 0);
    const liquid = h.getByRole("button", {name: "Liquid visualizer"});
    const geometric = h.getByRole("button", {name: "Geometric visualizer"});
    const classic = h.getByRole("button", {name: "Classic visualizer"});
    const woofer = h.locator('[data-mode="woofer"]');
    assert.equal(await woofer.getAttribute("aria-pressed"), "false");
    await woofer.click();
    for (const [toggle, other] of [[classic, liquid],[geometric, classic],[liquid, geometric]]) {
      await toggle.click();
      assert.equal(await toggle.getAttribute("aria-pressed"), "true");
      assert.equal(await other.getAttribute("aria-pressed"), "false");
    }
    await liquid.click();
    assert.equal(await liquid.getAttribute("aria-pressed"), "false");
    assert.equal(await woofer.getAttribute("aria-pressed"), "true");
    await woofer.click();
    assert.equal(await woofer.getAttribute("aria-pressed"), "false");
    assert(await h.locator("#visualizer").isVisible());
    await liquid.click();
    assert.deepEqual(await h.locator("#visualizer").boundingBox(), {
      x: 0, y: 0, ...h.viewportSize(),
    });
    await click(g, "sync");
    await g.waitForFunction(() =>
      document.querySelector("#toast").innerText.includes("Synced"),
    );
    await g.context().setOffline(true);
    await g.evaluate(() => window.partySocket.close());
    await g.waitForFunction(() =>
      document.querySelector(".toolbar").innerText.includes("Disconnected"),
    );
    await click(g, "sync");
    await g.context().setOffline(false);
    await g.waitForFunction(() =>
      document.querySelector(".toolbar").innerText.includes("Guest"),
    );
    await h.waitForFunction(
      () => document.querySelectorAll(".face").length === 1,
    );
    assert.equal(await h.locator(".face").textContent(), "👩🏽‍🚀");
    console.log("Guest disconnect, Sync and identity passed");
    await g.screenshot({ path: "phone.png" });
    await h.screenshot({ path: "player.png" });
    for (const expected of ["Moon Walk", "Satellite Rush"]) {
      await h.waitForTimeout(250);
      const first = await h.locator("[data-act=drag]").first().boundingBox();
      const second = await h.locator("[data-act=drag]").last().boundingBox();
      await h.mouse.move(first.x + 8, first.y + 8);
      await h.mouse.down();
      await h.mouse.move(second.x + 8, second.y + 10, { steps: 10 });
      await h.mouse.up();
      await g.waitForFunction(
        (title) => document.querySelector(".queue b")?.textContent === title,
        expected,
      );
    }
    await g.locator(".queue .info").first().click();
    await g.locator("#start").fill("4");
    await click(g, "confirm");
    await h.waitForFunction(
      () =>
        document.querySelector(".queue .item small:last-of-type") &&
        document.querySelector(".queue .item").innerText.includes("0:41"),
    );
    assert.equal(await h.locator("#queueTime").textContent(), "1:33");
    await click(h, "theme");
    await h.screenshot({ path: "console.png" });
    await click(h, "play");
    await click(h, "mix");
    assert.equal(await h.locator("#fadeLength").inputValue(), "16");
    await h.locator("#fadeLength").fill("5");

    await click(h, "secUp");
    await click(h, "schedule");
    await h.waitForFunction(() =>
      document.querySelector("#mixtext")?.innerText.includes("Mixing"),
    );
    await g.waitForFunction(
      () =>
        document.querySelector(".card .info b")?.textContent ===
        "Satellite Rush",
    );
    await click(h, "play");
    console.log("Party, trim and mix passed");
    await h.locator("#wave").click({
      position: {
        x: (await h.locator("#wave").boundingBox()).width * 0.91,
        y: 24,
      },
    });
    await click(h, "play");
    await h.waitForFunction(
      () =>
        navigator.mediaSession.playbackState === "playing" &&
        !document.querySelector("audio").paused,
    );
    await h.context().setOffline(true);
    await h.evaluate(() => window.partySocket?.close());
    await h.waitForSelector("#toast:not(:empty)");
    await h.waitForFunction(
      () => navigator.mediaSession.metadata?.title === "Moon Walk",
    );
    assert.equal(
      await h.evaluate(() => navigator.mediaSession.playbackState),
      "playing",
    );
    await h.context().setOffline(false);
    await g.waitForFunction(
      () =>
        document.querySelector(".card .info b")?.textContent === "Moon Walk",
    );
    await g.waitForFunction(
      () => document.querySelector("#elapsed")?.textContent !== "0:00",
    );
    await click(h, "play");
    console.log("Offline transition and guest resync passed");
    await click(g, "library");
    assert.deepEqual(await g.locator(".tabs button").allTextContents(), [
      "YouTube", "SoundCloud", "Party Library",
    ]);
    assert.equal(await g.locator("#results .item").count(), 0);
    await click(g, "saved");
    await g.fill("#query", "orbital");
    assert.equal(await g.locator("#results .item").count(), 1);
    await g.screenshot({path: "library.png"});
    await click(g, "enqueue");
    await g.waitForFunction(() => !document.querySelector("#results .item"));
    await h.waitForFunction(() =>
      document.querySelector(".queue .credit")?.textContent.includes("👩🏽‍🚀 Alex"),
    );
    await click(g, "back");
    await g.screenshot({ path: "guest.png", fullPage: true });
    await click(g, "library");
    await click(g, "YouTube");
    assert.equal(await g.inputValue("#query"), "");
    await g.fill("#query", "creative commons");
    await click(g, "submit");
    for (const provider of ["YouTube", "SoundCloud"]) {
      if (provider === "SoundCloud") await click(g, provider);
      await g.waitForSelector("." + provider, { timeout: 55000 });
      assert.equal(await g.locator(provider === "YouTube" ? ".SoundCloud" : ".YouTube").count(), 0);
      assert.equal(await g.locator("#results [data-act=enqueue]").count(), 0);
      const duration = await g
        .locator("." + provider)
        .first()
        .locator("..")
        .locator(".duration")
        .innerText();
      console.log(provider, duration);
      assert.match(duration, /^\d+:\d\d(:\d\d)?$/);
    }
    await g.screenshot({ path: "search.png" });
    assert.equal(errors.length, 0);
  } finally {
    await b.close();
  }
})();
