export const OK = 0;
export const FAIL = 1;
export const USAGE = 2;
export const NODE = 3;
export const PORT = 4;
export const NOT_READY = 5;

export const NODE_RANGE = "^20.19.0 || >=22.12.0";

export function nodeSupported(version = process.versions.node) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(String(version));
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (major === 20) return minor > 19 || (minor === 19 && patch >= 0);
  if (major === 22) return minor > 12 || (minor === 12 && patch >= 0);
  return major > 22;
}

export function nodeProblem(version = process.versions.node) {
  if (nodeSupported(version)) return null;
  return `Board Sync needs Node.js ${NODE_RANGE}. This computer is running ${version || "an unknown version"}. Install Node.js 20.19 or newer in the 20 line, or Node.js 22.12 or newer, from https://nodejs.org and run the command again.`;
}
