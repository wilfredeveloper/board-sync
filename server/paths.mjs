import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const HOST = "127.0.0.1";

export function dataDir({ demo = false } = {}) {
  if (demo) {
    return process.env.BOARD_SYNC_DEMO_HOME
      ? path.resolve(process.env.BOARD_SYNC_DEMO_HOME)
      : path.join(os.tmpdir(), "board-sync-demo");
  }
  if (process.env.BOARD_SYNC_HOME) return path.resolve(process.env.BOARD_SYNC_HOME);
  const home = os.homedir();
  if (process.platform === "win32") {
    return path.join(process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "BoardSync");
  }
  if (process.platform === "darwin") {
    return path.join(home, "Library", "Application Support", "BoardSync");
  }
  return path.join(process.env.XDG_DATA_HOME || path.join(home, ".local", "share"), "board-sync");
}

function savedPort() {
  try {
    const config = JSON.parse(readFileSync(path.join(dataDir(), "config.json"), "utf8"));
    const value = Number(config.port);
    if (Number.isInteger(value) && value >= 1 && value <= 65535) return value;
  } catch {
    // no saved port yet
  }
  return null;
}

export function portNumber({ demo = false } = {}) {
  const raw = demo ? process.env.BOARD_SYNC_DEMO_PORT : process.env.BOARD_SYNC_PORT;
  const fallback = demo ? 4174 : savedPort() ?? 4173;
  const value = Number(raw || fallback);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error("The board port must be a number from 1 to 65535.");
  }
  return value;
}

export function boardUrl(port) {
  return `http://${HOST}:${port}`;
}
