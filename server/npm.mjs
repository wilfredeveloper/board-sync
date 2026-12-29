import { spawnSync } from "node:child_process";
import { ROOT } from "./paths.mjs";

export function runNpm(args, { json = false } = {}) {
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const result = spawnSync(npm, args, {
    cwd: ROOT,
    encoding: "utf8",
    shell: process.platform === "win32",
    stdio: json ? ["ignore", "pipe", "pipe"] : "inherit",
  });
  if (json) {
    if (result.stdout) process.stderr.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
  }
  if (result.error && result.error.code === "ENOENT") {
    throw new Error("npm was not found. Install a supported Node.js from https://nodejs.org, which includes npm, and run the command again.");
  }
  if (result.status !== 0) throw new Error(`npm ${args.join(" ")} failed.`);
}
