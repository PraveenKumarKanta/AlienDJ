const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    let lan;
    for (const mode of ["native", "lan", "retry"]) {
      const h = await b.newPage({ viewport: { width: 390, height: 844 } });
      h.setDefaultTimeout(5000);
      const errors = [];
      h.on("pageerror", (e) => errors.push(e.message));
      await h.addInitScript((mode) => {
        if (mode === "retry") {
          let denied = false;
          const request = navigator.wakeLock.request.bind(navigator.wakeLock);
          navigator.wakeLock.request = (type) => {
            if (!denied) {
              denied = true;
              return Promise.reject(new Error("simulated battery saver"));
            }
            return request(type);
          };
        }
        window.visibility = (hidden) => {
          Object.defineProperty(document, "hidden", {
            value: hidden,
            configurable: true,
          });
          document.dispatchEvent(new Event("visibilitychange"));
        };
      }, mode);
      const click = (a) =>
        h
          .locator('[data-act="' + a + '"]')
          .first()
          .click();
      const status = (value) =>
        h.waitForSelector('[data-act="awake"][data-status="' + value + '"]');
      await h.goto(
        mode === "lan" ? lan : "http://localhost:" + (process.env.PORT || 3852),
      );
      await click("create");
      await h.fill("[name=nickname]", "Host");
      await click("submit");
      await h.waitForSelector(".invite");
      lan = new URL(await h.locator(".invite p").last().innerText()).origin;
      await click("close");
      await click("library");
      await click("demo");
      await h.waitForSelector("#next");
      await click("play");
      if (mode === "retry") {
        await status("blocked");
        await click("awake");
      }
      const expected = mode === "lan" ? "fallback" : "active";
      await status(expected);
      await h.waitForTimeout(1100);
      await status(expected);
      console.log(
        mode,
        await h.locator(".awake").textContent(),
        await h.locator("#elapsed").textContent(),
      );
      await h.screenshot({ path: ".build/" + mode + ".png" });
      await click("awake");
      await status("off");
      await click("awake");
      await status(expected);
      await h.evaluate(() => {
        window.visibility(true);
        document.querySelector("audio").pause();
      });
      await status("idle");
      await h.waitForTimeout(250);
      await h.evaluate(() => window.visibility(false));
      await status(expected);
      await h.waitForFunction(() => !document.querySelector("audio").paused);
      await click("play");
      await status("idle");
      assert.equal(
        await h.evaluate(() => document.querySelector("audio").paused),
        true,
      );
      assert.deepEqual(errors, []);
      await h.close();
    }
  } finally {
    await b.close();
  }
})();
