const { execFile } = require("child_process");

function isValidHwnd(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function buildWin32SwitchScript({ distractHwnd = null, workHwnd = null } = {}) {
  const validDistract = isValidHwnd(distractHwnd) ? distractHwnd : null;
  const validWork = isValidHwnd(workHwnd) && workHwnd !== validDistract ? workHwnd : null;

  if (!validDistract && !validWork) {
    return null;
  }

  const lines = [
    '$sig = \'[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd); [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);\';',
    "$w = Add-Type -MemberDefinition $sig -Name Win32FocusSwitch -Namespace LiveOS -PassThru;",
  ];

  if (validDistract) {
    lines.push(
      `if ($w::IsWindow([IntPtr]${validDistract})) { $null = $w::ShowWindowAsync([IntPtr]${validDistract}, 6) };`
    );
  }
  if (validWork) {
    lines.push(
      `if ($w::IsWindow([IntPtr]${validWork})) { if ($w::IsIconic([IntPtr]${validWork})) { $null = $w::ShowWindowAsync([IntPtr]${validWork}, 9) }; if ($w::SetForegroundWindow([IntPtr]${validWork})) { Write-Output 'FOCUSED' } };`
    );
  }

  return lines.join(" ");
}

function isSafeMacAppName(name) {
  return typeof name === "string" && /^[A-Za-z0-9 ._()-]{1,80}$/.test(name.trim());
}

function switchBackToWorkWindow({
  distractHwnd = null,
  workHwnd = null,
  workAppName = null,
  platform = process.platform,
  execFileFn = execFile,
  timeoutMs = 5000,
} = {}) {
  if (platform === "darwin" && isSafeMacAppName(workAppName)) {
    const cleanApp = workAppName.trim();
    return new Promise((resolve) => {
      execFileFn(
        "osascript",
        ["-e", `tell application "${cleanApp}" to activate`],
        { timeout: timeoutMs },
        (err) => {
          if (err) {
            resolve({
              ok: false,
              minimizedDistraction: false,
              focusedWorkWindow: false,
              error: err.message,
            });
            return;
          }
          resolve({
            ok: true,
            minimizedDistraction: false,
            focusedWorkWindow: true,
          });
        }
      );
    });
  }

  if (platform !== "win32") {
    return Promise.resolve({
      ok: false,
      minimizedDistraction: false,
      focusedWorkWindow: false,
    });
  }

  const validDistract = isValidHwnd(distractHwnd) ? distractHwnd : null;
  const validWork = isValidHwnd(workHwnd) && workHwnd !== validDistract ? workHwnd : null;
  const script = buildWin32SwitchScript({
    distractHwnd: validDistract,
    workHwnd: validWork,
  });

  if (!script) {
    return Promise.resolve({
      ok: false,
      minimizedDistraction: false,
      focusedWorkWindow: false,
    });
  }

  return new Promise((resolve) => {
    execFileFn(
      "powershell.exe",
      ["-NoProfile", "-WindowStyle", "Hidden", "-Command", script],
      { timeout: timeoutMs, windowsHide: true },
      (err, stdout = "") => {
        if (err) {
          resolve({
            ok: false,
            minimizedDistraction: false,
            focusedWorkWindow: false,
            error: err.message,
          });
          return;
        }
        const focusedWorkWindow = Boolean(validWork && String(stdout).includes("FOCUSED"));
        resolve({
          ok: true,
          minimizedDistraction: Boolean(validDistract),
          focusedWorkWindow,
        });
      }
    );
  });
}

module.exports = {
  isValidHwnd,
  buildWin32SwitchScript,
  switchBackToWorkWindow,
};
