import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { createBoardServer, listen } from "../server/http.mjs";
import { writeSecrets } from "../server/secrets.mjs";
import { setSettings, upsertItems } from "../server/store.mjs";
import { clean, freePort, pageHeaders, tempDir } from "./helpers.mjs";

async function withServer(fn) {
  const liveDir = tempDir("live-");
  const demoDir = tempDir("demo-");
  const port = await freePort();
  const server = createBoardServer({ liveDir, demoDir, port, livePort: port });
  await listen(server, port);
  try {
    await fn({ liveDir, demoDir, port });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    clean(liveDir);
    clean(demoDir);
  }
}

test("setup stores the key on the server and never sends it back", async () => {
  await withServer(async ({ liveDir, port }) => {
    writeSecrets(liveDir, { webhookUrl: "https://example.invalid/hook" });
    const before = await fetch(`http://127.0.0.1:${port}/api/session`);
    const setup = await before.json();
    assert.equal(setup.mode, "setup");
    assert.equal(setup.urlConfigured, true);
    assert.equal("webhookKey" in setup, false);

    const saved = await fetch(`http://127.0.0.1:${port}/api/setup`, {
      method: "POST",
      headers: pageHeaders(port),
      body: JSON.stringify({ webhookKey: "secret-key-value" }),
    });
    const body = await saved.json();
    assert.equal(saved.status, 200);
    assert.equal(JSON.stringify(body).includes("secret-key-value"), false);
    assert.equal(readFileSync(path.join(liveDir, "secrets.json"), "utf8").includes("secret-key-value"), true);

    const after = await (await fetch(`http://127.0.0.1:${port}/api/session`)).json();
    assert.equal(after.mode, "board");
    assert.equal(JSON.stringify(after).includes("secret-key-value"), false);
    assert.equal("webhookKey" in after, false);
  });
});

test("another website cannot change the board", async () => {
  await withServer(async ({ liveDir, port }) => {
    await setSettings(liveDir, { timezone: "UTC", bots: [{ key: "harbor", name: "Harbor" }] });
    await upsertItems(liveDir, [
      {
        id: "book-ferry",
        title: "Book the ferry",
        ownerBot: "harbor",
        status: "pending",
        priority: "normal",
        summary: "Two seats.",
        nextStep: "Confirm names.",
      },
    ]);
    const blocked = await fetch(`http://127.0.0.1:${port}/api/board`, {
      method: "POST",
      headers: {
        host: `127.0.0.1:${port}`,
        origin: "https://evil.example",
        "content-type": "application/json",
        "sec-fetch-site": "cross-site",
      },
      body: JSON.stringify({ id: "book-ferry", status: "done" }),
    });
    assert.equal(blocked.status, 403);
    const board = await (await fetch(`http://127.0.0.1:${port}/api/board`)).json();
    assert.equal(board.items[0].status, "pending");
  });
});

test("demo requests never touch the real board", async () => {
  await withServer(async ({ liveDir, demoDir, port }) => {
    await setSettings(liveDir, { timezone: "UTC", bots: [{ key: "harbor", name: "Harbor" }] });
    await upsertItems(liveDir, [
      {
        id: "real-card",
        title: "Real card",
        ownerBot: "harbor",
        status: "pending",
        priority: "normal",
        summary: "Real task.",
        nextStep: "Keep this.",
      },
    ]);
    const demo = await (await fetch(`http://127.0.0.1:${port}/api/board?demo=1`)).json();
    assert.equal(demo.items.some((item) => item.id === "real-card"), false);
    assert.equal(demo.items.some((item) => item.id === "demo-ferry-tickets"), true);

    const moved = await fetch(`http://127.0.0.1:${port}/api/board?demo=1`, {
      method: "POST",
      headers: pageHeaders(port),
      body: JSON.stringify({ id: "demo-ferry-tickets", status: "in-progress" }),
    });
    assert.equal(moved.status, 200);
    const live = await (await fetch(`http://127.0.0.1:${port}/api/board`)).json();
    assert.equal(live.items[0].id, "real-card");
    assert.equal(live.items[0].status, "pending");
    assert.equal(existsSync(path.join(demoDir, "board.json")), true);
  });
});

test("the demo refuses to store a webhook key", async () => {
  await withServer(async ({ liveDir, port }) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/setup?demo=1`, {
      method: "POST",
      headers: pageHeaders(port),
      body: JSON.stringify({ webhookKey: "secret-key-value" }),
    });
    assert.equal(res.status, 400);
    assert.equal(existsSync(path.join(liveDir, "secrets.json")), false);
  });
});
