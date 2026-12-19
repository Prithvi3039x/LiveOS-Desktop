const test = require("node:test");
const assert = require("node:assert/strict");
const EventEmitter = require("node:events");

const { createUpdateService } = require("../updater/updateService");

class FakeAutoUpdater extends EventEmitter {
  constructor() {
    super();
    this.autoDownload = true;
    this.autoInstallOnAppQuit = false;
    this.checked = 0;
    this.downloaded = 0;
    this.installed = 0;
  }

  async checkForUpdates() {
    this.checked += 1;
    this.emit("checking-for-update");
    this.emit("update-available", { version: "1.2.0" });
  }

  async downloadUpdate() {
    this.downloaded += 1;
    this.emit("download-progress", { percent: 55.4 });
    this.emit("update-downloaded", { version: "1.2.0" });
  }

  quitAndInstall() {
    this.installed += 1;
  }
}

test("updateService handles dev-mode unsupported state and packaged check/download/install lifecycle", async () => {
  const devService = createUpdateService({ currentVersion: "1.1.0", isPackaged: false });
  assert.strictEqual(devService.getStatus().state, "unsupported");
  const devCheck = await devService.checkForUpdates();
  assert.strictEqual(devCheck.state, "unsupported");
  assert.strictEqual(devService.installUpdate(), false);

  const fakeUpdater = new FakeAutoUpdater();
  const seenStates = [];
  const prodService = createUpdateService({
    autoUpdater: fakeUpdater,
    currentVersion: "1.1.0",
    isPackaged: true,
    onStatusChange: (next) => seenStates.push(next.state),
  });

  const avail = await prodService.checkForUpdates();
  assert.strictEqual(fakeUpdater.autoDownload, false);
  assert.strictEqual(avail.state, "available");
  assert.strictEqual(avail.availableVersion, "1.2.0");

  const done = await prodService.downloadUpdate();
  assert.strictEqual(done.state, "downloaded");
  assert.strictEqual(done.downloadPercent, 100);
  assert.ok(seenStates.includes("downloading"));

  assert.strictEqual(prodService.installUpdate(), true);
  assert.strictEqual(fakeUpdater.installed, 1);
});
