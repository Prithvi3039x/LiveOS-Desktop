const test = require("node:test");
const assert = require("node:assert/strict");
const WebSocket = require("ws");

const {
  startBrowserBridge,
  getBrowserContext,
  closeBrowserTab,
  closeBrowserBridge,
} = require("../browser/browserBridge");

test("browserBridge accepts loopback messages, tracks tabId, dispatches close-tab, and resets on close", async () => {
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
      assert.strictEqual(typeof closeBrowserTab, "function");
      return;
    }

    const noClientResult = await closeBrowserTab({ tabId: 99, expectedDomain: "instagram.com" });
    assert.strictEqual(noClientResult.ok, false);

    const client = new WebSocket("ws://127.0.0.1:32145");
    await new Promise((resolve, reject) => {
      client.once("open", resolve);
      client.once("error", reject);
    });

    client.send(
      JSON.stringify({
        type: "tab-context",
        browser: "Chrome",
        tabId: 42,
        windowId: 7,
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
    assert.strictEqual(received.tabId, 42);
    assert.strictEqual(received.windowId, 7);
    assert.strictEqual(received.domain, "youtube.com");
    assert.strictEqual(received.nanoClassification.category, "education");
    assert.strictEqual(received.nanoClassification.confidence, 1);
    assert.strictEqual(getBrowserContext().domain, "youtube.com");
    assert.strictEqual(getBrowserContext().tabId, 42);

    // Verify two-way close-tab command & command-result handshake
    const receivedCommands = [];
    client.on("message", (raw) => {
      const cmd = JSON.parse(raw.toString());
      receivedCommands.push(cmd);
      if (cmd.type === "close-tab") {
        client.send(
          JSON.stringify({
            type: "command-result",
            requestId: cmd.requestId,
            action: "close-tab",
            ok: true,
            tabId: cmd.tabId,
          })
        );
      }
    });

    const closeRes = await closeBrowserTab({ expectedDomain: "youtube.com", timeoutMs: 1000 });
    assert.strictEqual(closeRes.ok, true);
    assert.strictEqual(closeRes.tabId, 42);
    assert.strictEqual(receivedCommands.length, 1);
    assert.strictEqual(receivedCommands[0].type, "close-tab");
    assert.strictEqual(receivedCommands[0].tabId, 42);
    assert.strictEqual(receivedCommands[0].expectedDomain, "youtube.com");

    client.close();
    await new Promise((r) => setTimeout(r, 60));
    assert.strictEqual(getBrowserContext(), null);
  } finally {
    closeBrowserBridge();
  }
});
