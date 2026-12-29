import { readSecrets } from "./secrets.mjs";

/** POST JSON to the companion bot. Never logs the URL, the key, or the response body. */
export async function postToBot(dir, payload) {
  const secrets = readSecrets(dir);
  if (!secrets.webhookUrl || !secrets.webhookKey) {
    return { ok: false, error: "The companion bot is not connected yet." };
  }
  let parsed;
  try {
    parsed = new URL(secrets.webhookUrl);
  } catch {
    return { ok: false, error: "The companion bot address is not a valid URL." };
  }
  if (parsed.protocol !== "https:") return { ok: false, error: "The companion bot address must use https." };

  let upstream;
  try {
    upstream = await fetch(parsed, {
      method: "POST",
      headers: { Authorization: "Bearer " + secrets.webhookKey, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
      redirect: "error",
    });
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "timed out after 15 seconds" : "could not be reached";
    return { ok: false, error: "The companion bot " + reason + "." };
  }
  if (!upstream.ok) {
    await upstream.body?.cancel().catch(() => undefined);
    return { ok: false, error: "The companion bot answered " + upstream.status + "." };
  }
  await upstream.body?.cancel().catch(() => undefined);
  return { ok: true };
}
