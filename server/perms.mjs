import { spawnSync } from "node:child_process";
import { chmodSync } from "node:fs";
import os from "node:os";

function restrictWindows(target, directory) {
  const user = os.userInfo().username;
  const grant = directory ? `${user}:(OI)(CI)F` : `${user}:F`;
  spawnSync("icacls", [target, "/inheritance:r", "/grant:r", grant], {
    windowsHide: true,
    stdio: "ignore",
  });
}

export function restrictDir(dir) {
  try {
    chmodSync(dir, 0o700);
  } catch {
    // Windows ignores POSIX modes.
  }
  if (process.platform === "win32") restrictWindows(dir, true);
}

export function restrictFile(file) {
  try {
    chmodSync(file, 0o600);
  } catch {
    // Windows ignores POSIX modes.
  }
  if (process.platform === "win32") restrictWindows(file, false);
}
