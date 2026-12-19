const test = require("node:test");
const assert = require("node:assert/strict");

const {
  isValidHwnd,
  buildWin32SwitchScript,
  switchBackToWorkWindow,
} = require("../browser/desktopWindowHelper");

test("desktopWindowHelper validates HWNDs and builds safe Win32 switch scripts", () => {
  assert.strictEqual(isValidHwnd(123456), true);
  assert.strictEqual(isValidHwnd(0), false);
  assert.strictEqual(isValidHwnd(-5), false);
  assert.strictEqual(isValidHwnd("123456"), false);

  assert.strictEqual(buildWin32SwitchScript({ distractHwnd: 0, workHwnd: null }), null);

  const script = buildWin32SwitchScript({ distractHwnd: 4444, workHwnd: 8888 });
  assert.ok(script.includes("ShowWindowAsync([IntPtr]4444, 6)"));
  assert.ok(script.includes("ShowWindowAsync([IntPtr]8888, 9)"));
  assert.ok(script.includes("SetForegroundWindow([IntPtr]8888)"));

  // Identical distract/work HWND should minimize distraction without foregrounding itself
  const sameHwndScript = buildWin32SwitchScript({ distractHwnd: 4444, workHwnd: 4444 });
  assert.ok(sameHwndScript.includes("ShowWindowAsync([IntPtr]4444, 6)"));
  assert.ok(!sameHwndScript.includes("SetForegroundWindow([IntPtr]"));
  assert.ok(!sameHwndScript.includes("Write-Output 'FOCUSED'"));
});

test("switchBackToWorkWindow handles non-Windows platforms and invokes injected PowerShell cleanly", async () => {
  const nonWin = await switchBackToWorkWindow({
    distractHwnd: 100,
    workHwnd: 200,
    platform: "darwin",
  });
  assert.deepStrictEqual(nonWin, {
    ok: false,
    minimizedDistraction: false,
    focusedWorkWindow: false,
  });

  const calls = [];
  const winSuccess = await switchBackToWorkWindow({
    distractHwnd: 100,
    workHwnd: 200,
    platform: "win32",
    execFileFn: (cmd, args, opts, cb) => {
      calls.push({ cmd, args, opts });
      cb(null, "FOCUSED\r\n");
    },
  });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].cmd, "powershell.exe");
  assert.deepStrictEqual(winSuccess, {
    ok: true,
    minimizedDistraction: true,
    focusedWorkWindow: true,
  });

  const winFailed = await switchBackToWorkWindow({
    distractHwnd: 100,
    workHwnd: 200,
    platform: "win32",
    execFileFn: (_cmd, _args, _opts, cb) => cb(new Error("timeout")),
  });
  assert.strictEqual(winFailed.ok, false);
  assert.strictEqual(winFailed.focusedWorkWindow, false);

  const macCalls = [];
  const macSuccess = await switchBackToWorkWindow({
    workAppName: "Visual Studio Code",
    platform: "darwin",
    execFileFn: (cmd, args, opts, cb) => {
      macCalls.push({ cmd, args, opts });
      cb(null, "");
    },
  });
  assert.strictEqual(macCalls.length, 1);
  assert.strictEqual(macCalls[0].cmd, "osascript");
  assert.deepStrictEqual(macSuccess, {
    ok: true,
    minimizedDistraction: false,
    focusedWorkWindow: true,
  });

  // Reject unsafe characters in macOS app name to prevent AppleScript injection
  const macUnsafe = await switchBackToWorkWindow({
    workAppName: 'Code" & do shell script "whoami',
    platform: "darwin",
  });
  assert.strictEqual(macUnsafe.ok, false);
});
