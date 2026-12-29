import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT, dataDir, portNumber } from "./paths.mjs";
import { writeJsonAtomic } from "./files.mjs";

const LABEL = "local.board-sync";

export function nodePath() {
  return process.execPath;
}

export function cliPath() {
  return path.join(ROOT, "bin", "board-sync.mjs");
}

function xml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function systemdQuote(value) {
  return `"${String(value).replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

export function unitPaths(platform = process.platform) {
  const home = os.homedir();
  const override = process.env.BOARD_SYNC_SERVICE_FILE;
  if (platform === "win32") {
    const startup = path.join(process.env.APPDATA || path.join(home, "AppData", "Roaming"), "Microsoft", "Windows", "Start Menu", "Programs", "Startup");
    return { kind: "windows-startup", file: override || path.join(startup, "Board Sync.cmd") };
  }
  if (platform === "darwin") {
    return { kind: "launchd", file: override || path.join(home, "Library", "LaunchAgents", `${LABEL}.plist`) };
  }
  return { kind: "systemd", file: override || path.join(process.env.XDG_CONFIG_HOME || path.join(home, ".config"), "systemd", "user", "board-sync.service") };
}

export function saveBoardPort(port = portNumber()) {
  writeJsonAtomic(path.join(dataDir(), "config.json"), { port });
}

export function serviceOwnedByThisClone(body, cloneCli = cliPath()) {
  return typeof body === "string" && body.includes(cloneCli);
}

export function loginServiceConflict() {
  const target = unitPaths();
  if (!existsSync(target.file)) return null;
  const body = readFileSync(target.file, "utf8");
  if (serviceOwnedByThisClone(body)) return null;
  return "A Board Sync login service is already installed from a different copy. Nothing was changed.";
}

export function renderServiceFile(platform = process.platform) {
  const node = nodePath();
  const cli = cliPath();
  const home = dataDir();
  const port = String(portNumber());
  if (platform === "win32") {
    return `@echo off\r\nset "BOARD_SYNC_HOME=${home}"\r\nset "BOARD_SYNC_PORT=${port}"\r\nstart "Board Sync" /min "${node}" "${cli}" serve\r\n`;
  }
  if (platform === "darwin") {
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(node)}</string>
    <string>${xml(cli)}</string>
    <string>serve</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key><false/>
  </dict>
  <key>EnvironmentVariables</key>
  <dict>
    <key>BOARD_SYNC_HOME</key><string>${xml(home)}</string>
    <key>BOARD_SYNC_PORT</key><string>${xml(port)}</string>
  </dict>
</dict>
</plist>
`;
  }
  return `[Unit]
Description=Board Sync
After=default.target

[Service]
Type=simple
WorkingDirectory=${systemdQuote(ROOT)}
ExecStart=${systemdQuote(node)} ${systemdQuote(cli)} serve
Restart=on-failure
Environment=BOARD_SYNC_HOME=${systemdQuote(home)}
Environment=BOARD_SYNC_PORT=${port}

[Install]
WantedBy=default.target
`;
}

function run(command, args) {
  return spawnSync(command, args, { encoding: "utf8" });
}

export function installLoginService() {
  const conflict = loginServiceConflict();
  if (conflict) throw new Error(conflict);
  const target = unitPaths();
  mkdirSync(path.dirname(target.file), { recursive: true });
  const body = renderServiceFile();
  if (!existsSync(target.file) || readFileSync(target.file, "utf8") !== body) writeFileSync(target.file, body);
  if (target.kind === "systemd") {
    const reload = run("systemctl", ["--user", "daemon-reload"]);
    if (reload.status !== 0) {
      throw new Error("Could not talk to the systemd user service. Board Sync was not set to start at login. " + (reload.stderr || reload.stdout || "").trim());
    }
    const enable = run("systemctl", ["--user", "enable", "board-sync.service"]);
    if (enable.status !== 0) {
      throw new Error("Could not enable the Board Sync login service. " + (enable.stderr || enable.stdout || "").trim());
    }
  } else if (target.kind === "launchd") {
    run("launchctl", ["bootout", `gui/${process.getuid()}`, target.file]);
    const load = run("launchctl", ["bootstrap", `gui/${process.getuid()}`, target.file]);
    if (load.status !== 0) {
      const fallback = run("launchctl", ["load", "-w", target.file]);
      if (fallback.status !== 0) throw new Error("Could not start the Board Sync login service. " + (load.stderr || fallback.stderr || "").trim());
    }
  }
  return target;
}

export function startLoginService() {
  const target = unitPaths();
  if (target.kind === "systemd") {
    const start = run("systemctl", ["--user", "start", "board-sync.service"]);
    if (start.status !== 0) {
      throw new Error("Could not start the Board Sync login service. " + (start.stderr || start.stdout || "").trim());
    }
  } else if (target.kind === "launchd") {
    const kick = run("launchctl", ["kickstart", `gui/${process.getuid()}/${LABEL}`]);
    if (kick.status !== 0) {
      throw new Error("Could not start the Board Sync login service. " + (kick.stderr || kick.stdout || "").trim());
    }
  }
  return target;
}

export function restartLoginService() {
  const target = unitPaths();
  if (target.kind === "systemd") {
    const restart = run("systemctl", ["--user", "restart", "board-sync.service"]);
    return restart.status === 0;
  }
  if (target.kind === "launchd" && existsSync(target.file)) {
    run("launchctl", ["kickstart", "-k", `gui/${process.getuid()}/${LABEL}`]);
    return true;
  }
  return false;
}

export function removeLoginService() {
  const conflict = loginServiceConflict();
  if (conflict) return unitPaths();
  const target = unitPaths();
  if (target.kind === "systemd") {
    run("systemctl", ["--user", "disable", "--now", "board-sync.service"]);
  } else if (target.kind === "launchd" && existsSync(target.file)) {
    run("launchctl", ["bootout", `gui/${process.getuid()}`, target.file]);
    run("launchctl", ["unload", target.file]);
  }
  rmSync(target.file, { force: true });
  return target;
}

export function loginServiceInstalled() {
  const target = unitPaths();
  if (!existsSync(target.file)) return false;
  return serviceOwnedByThisClone(readFileSync(target.file, "utf8"));
}

export function startBackground() {
  const child = spawn(process.execPath, [cliPath(), "serve"], {
    detached: true,
    stdio: "ignore",
    env: process.env,
    windowsHide: true,
  });
  child.unref();
  return child.pid;
}

export function readPid(dir) {
  try {
    return Number(readFileSync(path.join(dir, "server.pid"), "utf8").trim());
  } catch {
    return 0;
  }
}

export function writePid(dir, pid) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(path.join(dir, "server.pid"), String(pid) + "\n", { mode: 0o600 });
}

export function clearPid(dir) {
  rmSync(path.join(dir, "server.pid"), { force: true });
}

export function pidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function stopPid(dir) {
  const pid = readPid(dir);
  if (pidAlive(pid)) {
    try {
      process.kill(pid);
    } catch {
      // already stopped
    }
  }
  clearPid(dir);
}
