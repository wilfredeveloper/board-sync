import { closeSync, openSync, readFileSync, rmSync, writeSync } from "node:fs";
import path from "node:path";
import { ensureDir } from "./files.mjs";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function withLock(dir, fn) {
  ensureDir(dir);
  const lock = path.join(dir, "board.lock");
  for (let attempt = 0; attempt < 80; attempt++) {
    try {
      const fd = openSync(lock, "wx", 0o600);
      try {
        writeSync(fd, String(process.pid));
      } finally {
        closeSync(fd);
      }
      try {
        return await fn();
      } finally {
        rmSync(lock, { force: true });
      }
    } catch (error) {
      if (!error || error.code !== "EEXIST") throw error;
      let holder = 0;
      try {
        holder = Number(readFileSync(lock, "utf8").trim());
      } catch {
        holder = 0;
      }
      if (holder && !pidAlive(holder)) rmSync(lock, { force: true });
      await sleep(25);
    }
  }
  throw new Error("The board is busy with another change. Try again.");
}
