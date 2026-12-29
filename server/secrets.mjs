import { existsSync } from "node:fs";
import path from "node:path";
import { readJson, writeJsonAtomic } from "./files.mjs";
import { restrictFile } from "./perms.mjs";

function secretsPath(dir) {
  return path.join(dir, "secrets.json");
}

export function readSecrets(dir) {
  const data = readJson(secretsPath(dir), {});
  return {
    webhookUrl: typeof data.webhookUrl === "string" ? data.webhookUrl : "",
    webhookKey: typeof data.webhookKey === "string" ? data.webhookKey : "",
  };
}

/** Safe to send to the browser. Never includes the key. */
export function secretStatus(dir) {
  const secrets = readSecrets(dir);
  return {
    urlConfigured: Boolean(secrets.webhookUrl),
    keyConfigured: Boolean(secrets.webhookKey),
    webhookUrl: secrets.webhookUrl || null,
  };
}

export function writeSecrets(dir, patch) {
  const current = readSecrets(dir);
  const next = {
    webhookUrl: patch.webhookUrl === undefined ? current.webhookUrl : String(patch.webhookUrl).trim(),
    webhookKey: patch.webhookKey === undefined ? current.webhookKey : String(patch.webhookKey).trim(),
  };
  if (next.webhookUrl) {
    let parsed;
    try {
      parsed = new URL(next.webhookUrl);
    } catch {
      throw new Error("The webhook URL is not a valid URL.");
    }
    if (parsed.protocol !== "https:") throw new Error("The webhook URL must use https.");
  }
  const file = secretsPath(dir);
  writeJsonAtomic(file, next, 0o600);
  if (existsSync(file)) restrictFile(file);
  return secretStatus(dir);
}

export function webhookReady(dir) {
  const secrets = readSecrets(dir);
  return Boolean(secrets.webhookUrl && secrets.webhookKey);
}
