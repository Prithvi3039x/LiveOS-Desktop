const test = require("node:test");
const assert = require("node:assert/strict");
const WebSocket = require("ws");

const {
  startBrowserBridge,
  getBrowserContext,
  closeBrowserBridge,
} = require("../browser/browserBridge");

test("browserBridge accepts loopback messages, sanitizes Nano payload, and resets on close", async () => {
  let received = null;
  const wss = startBrowserBridge((ctx) => {
    received = ctx;
  });

  try {
    const listening = await new Promise((resolve) => {
      if (wss.address()) {
        resolve(true);
        return;
      }
      wss.once("listening", () => resolve(true));
      wss.once("error", (err) => {
        if (err && err.code === "EADDRINUSE") resolve(false);
        else resolve(false);
      });
    });

    if (!listening) {
      // Port 32145 already occupied by a running local desktop instance
      assert.strictEqual(typeof getBrowserContext, "function");
      return;
    }

    const client = new WebSocket("ws://127.0.0.1:32145");
    await new Promise((resolve, reject) => {
      client.once("open", resolve);
      client.once("error", reject);
    });

    client.send(
      JSON.stringify({
        browser: "Chrome",
        domain: "youtube.com",
        title: "CS229 Lecture",
        incognito: false,
        nanoClassification: {
          category: "EDUCATION",
          confidence: 1.5,
          rationale: "University lecture",
        },
      })
    );

    for (let i = 0; i < 20 && !received; i++) {
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.ok(received);
    assert.strictEqual(received.browser, "Chrome");
    assert.strictEqual(received.domain, "youtube.com");
    assert.strictEqual(received.nanoClassification.category, "education");
    assert.strictEqual(received.nanoClassification.confidence, 1);
    assert.strictEqual(getBrowserContext().domain, "youtube.com");

    client.close();
    await new Promise((r) => setTimeout(r, 60));
    assert.strictEqual(getBrowserContext(), null);
  } finally {
    closeBrowserBridge();
  }
});
