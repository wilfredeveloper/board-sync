import { createReadStream, existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { isMove, isStatusChange } from "../shared/move.mjs";
import { HOST, ROOT, boardUrl } from "./paths.mjs";
import { secretStatus, webhookReady, writeSecrets } from "./secrets.mjs";
import {
  BoardError,
  beginSync,
  changeStatus,
  finishDemoSyncIfDue,
  markSyncDelivery,
  moveCard,
  readBoard,
  readFlags,
  readSync,
  writeFlags,
} from "./store.mjs";
import { performKickoff } from "./kickoff.mjs";
import { postToBot } from "./webhook.mjs";

const DIST = path.join(ROOT, "dist");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".json": "application/json; charset=utf-8",
};

function send(res, status, body) {
  const payload = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  res.end(payload);
}

function hostAllowed(req, port) {
  const host = req.headers.host ?? "";
  return host === `${HOST}:${port}` || host === `localhost:${port}`;
}

/** Other websites in the same browser must not be able to change this board. */
export function fromOwnPage(req, port) {
  if (!hostAllowed(req, port)) return false;
  const origin = req.headers.origin;
  const allowed = new Set([`http://${HOST}:${port}`, `http://localhost:${port}`]);
  if (origin && !allowed.has(origin)) return false;
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin" && site !== "none") return false;
  if (!origin && site !== "same-origin" && site !== "none") return false;
  const type = req.headers["content-type"] ?? "";
  return type.startsWith("application/json");
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 256 * 1024) throw new Error("request too large");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text.trim()) return {};
  return JSON.parse(text);
}

async function serveStatic(req, res, url) {
  let file = path.normalize(path.join(DIST, decodeURIComponent(url.pathname)));
  if (!file.startsWith(DIST + path.sep) && file !== DIST) {
    res.writeHead(403).end();
    return;
  }
  const info = await stat(file).catch(() => null);
  if (!info || info.isDirectory()) file = path.join(DIST, "index.html");
  if (!existsSync(file)) {
    res.writeHead(503, { "content-type": "text/plain; charset=utf-8" }).end("The board is not built yet. Run the install command.");
    return;
  }
  res.writeHead(200, {
    "content-type": TYPES[path.extname(file)] ?? "application/octet-stream",
    "cache-control": file.startsWith(path.join(DIST, "assets")) ? "public, max-age=31536000, immutable" : "no-cache",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  if (req.method === "HEAD") res.end();
  else createReadStream(file).pipe(res);
}

export function createBoardServer({ liveDir, demoDir, port, demoOnly = false, livePort = port }) {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", boardUrl(port));
      if (!hostAllowed(req, port)) {
        send(res, 403, { error: "This board only answers on this computer." });
        return;
      }

      const demo = demoOnly || url.searchParams.get("demo") === "1";
      const dir = demo ? demoDir : liveDir;
      const opts = { demo };

      if (url.pathname === "/api/session" && req.method === "GET") {
        const board = readBoard(dir, opts);
        const connected = demo || webhookReady(liveDir);
        const secrets = demo ? { urlConfigured: false, keyConfigured: false, webhookUrl: null } : secretStatus(liveDir);
        send(res, 200, {
          mode: demo ? "demo" : connected ? "board" : "setup",
          demo,
          demoOnly,
          companionName: board.companionName,
          timezone: board.timezone,
          urlConfigured: secrets.urlConfigured,
          keyConfigured: secrets.keyConfigured,
          webhookUrl: secrets.webhookUrl,
          liveUrl: boardUrl(livePort),
        });
        return;
      }

      if (url.pathname === "/api/board" && req.method === "GET") {
        send(res, 200, readBoard(dir, opts));
        return;
      }

      if (url.pathname === "/api/sync" && req.method === "GET") {
        if (demo) await finishDemoSyncIfDue(dir);
        send(res, 200, { data: readSync(dir), now: Date.now() });
        return;
      }

      if (req.method === "POST") {
        if (!fromOwnPage(req, port)) {
          send(res, 403, { error: "This change has to come from the board itself." });
          return;
        }
        let body;
        try {
          body = await readBody(req);
        } catch {
          send(res, 400, { error: "The request body is not valid JSON." });
          return;
        }

        if (url.pathname === "/api/setup") {
          if (demo) {
            send(res, 400, { error: "The demo does not store a webhook key." });
            return;
          }
          const webhookUrl = typeof body.webhookUrl === "string" ? body.webhookUrl : undefined;
          const webhookKey = typeof body.webhookKey === "string" ? body.webhookKey : "";
          if (!webhookKey.trim()) {
            send(res, 400, { error: "Paste the webhook key." });
            return;
          }
          try {
            send(res, 200, writeSecrets(liveDir, { webhookUrl, webhookKey }));
          } catch (error) {
            send(res, 400, { error: error instanceof Error ? error.message : "Could not save the webhook." });
          }
          return;
        }

        if (url.pathname === "/api/board") {
          if (!isMove(body)) {
            send(res, 400, { error: "That move is not valid." });
            return;
          }
          send(res, 200, await moveCard(dir, body, opts));
          return;
        }

        const statusMatch = /^\/api\/items\/([^/]+)\/status$/.exec(url.pathname);
        if (statusMatch) {
          if (!isStatusChange(body)) {
            send(res, 400, { error: "Send status done or pending." });
            return;
          }
          send(res, 200, await changeStatus(dir, decodeURIComponent(statusMatch[1]), body, opts));
          return;
        }

        if (url.pathname === "/api/kickoff") {
          const itemId = body?.itemId;
          const note = typeof body?.note === "string" ? body.note.trim() : "";
          if (typeof itemId !== "string" || !itemId) {
            send(res, 400, { error: "Send the card id." });
            return;
          }
          if (note.length > 500) {
            send(res, 400, { error: "The note is too long." });
            return;
          }
          if (demo) {
            const flags = readFlags(dir);
            if (flags.failKickoff) {
              writeFlags(dir, { ...flags, failKickoff: false });
              send(res, 502, { error: "The demo bot could not be reached. The card was not changed." });
              return;
            }
          }
          send(res, 200, { ok: true, board: await performKickoff(dir, itemId, note, { demo }) });
          return;
        }

        if (url.pathname === "/api/sync") {
          if (typeof body !== "object" || body === null || Array.isArray(body) || Object.keys(body).length > 0) {
            send(res, 400, { error: "Send an empty JSON object." });
            return;
          }
          const started = await beginSync(dir, opts);
          const requestedAt = started.request.requestedAt;
          if (demo) {
            const data = await markSyncDelivery(dir, requestedAt, true);
            send(res, 202, { ok: true, data, now: Date.now() });
            return;
          }
          const sent = await postToBot(liveDir, { action: "sync", requestedAt });
          const data = await markSyncDelivery(dir, requestedAt, sent.ok, sent.ok ? undefined : sent.error);
          if (!sent.ok) {
            send(res, 502, { error: sent.error, data, now: Date.now() });
            return;
          }
          send(res, 202, { ok: true, data, now: Date.now() });
          return;
        }

        if (url.pathname === "/api/demo") {
          if (!demo) {
            send(res, 400, { error: "This control only works in the demo." });
            return;
          }
          writeFlags(dir, { ...readFlags(dir), failKickoff: true });
          send(res, 200, { ok: true });
          return;
        }
      }

      if (req.method !== "GET" && req.method !== "HEAD") {
        send(res, 405, { error: "That method is not allowed." });
        return;
      }
      await serveStatic(req, res, url);
    } catch (error) {
      if (error instanceof BoardError) send(res, error.status, error.body);
      else send(res, 500, { error: error instanceof Error ? error.message : "Something went wrong." });
    }
  });
}

export function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, HOST, () => resolve());
  });
}
