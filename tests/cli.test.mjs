import assert from "node:assert/strict";
import { createServer } from "node:net";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { clean, freePort, runCli, startCli, tempDir, waitFor } from "./helpers.mjs";

test("status reports a useful code when the board is not running", async () => {
  const home = tempDir();
  const port = await freePort();
  try {
    const result = await runCli(["status", "--json"], {
      BOARD_SYNC_HOME: home,
      BOARD_SYNC_PORT: String(port),
    });
    assert.equal(result.code, 1);
    const body = JSON.parse(result.stdout);
    assert.equal(body.running, false);
    assert.equal(body.dataDir, home);
    assert.equal(JSON.stringify(body).includes("webhookKey"), false);
  } finally {
    clean(home);
  }
});

test("bot commands read and update the local board without a token", async () => {
  const home = tempDir();
  try {
    const settings = await runCli(["settings", "-", "--json"], { BOARD_SYNC_HOME: home }, JSON.stringify({
      timezone: "UTC",
      companionName: "Companion",
      bots: [{ key: "harbor", name: "Harbor" }],
    }));
    assert.equal(settings.code, 0, settings.stderr);

    const created = await runCli(["upsert", "-", "--json"], { BOARD_SYNC_HOME: home }, JSON.stringify({
      items: [
        {
          id: "book-ferry",
          title: "Book the ferry",
          ownerBot: "harbor",
          status: "pending",
          priority: "normal",
          summary: "Two seats.",
          nextStep: "Confirm names.",
        },
      ],
    }));
    assert.equal(created.code, 0, created.stderr);

    const board = await runCli(["board", "--json"], { BOARD_SYNC_HOME: home });
    assert.equal(board.code, 0, board.stderr);
    const payload = JSON.parse(board.stdout);
    assert.equal(payload.board.items[0].id, "book-ferry");
    assert.equal(payload.board.items[0].revision, 1);

    const stale = await runCli(["upsert", "-", "--json"], { BOARD_SYNC_HOME: home }, JSON.stringify({
      items: [{ id: "book-ferry", ifRevision: 0, summary: "Stale." }],
    }));
    assert.equal(stale.code, 1);
    assert.match(stale.stdout, /revision|changed/i);
  } finally {
    clean(home);
  }
});

test("set-webhook-url saves the URL and does not print a key", async () => {
  const home = tempDir();
  try {
    const result = await runCli(["set-webhook-url", "https://example.invalid/hook", "--json"], { BOARD_SYNC_HOME: home });
    assert.equal(result.code, 0, result.stderr);
    const body = JSON.parse(result.stdout);
    assert.equal(body.urlConfigured, true);
    assert.equal(body.keyConfigured, false);
    assert.equal(result.stdout.includes("secret"), false);
    const saved = JSON.parse(readFileSync(path.join(home, "secrets.json"), "utf8"));
    assert.equal(saved.webhookUrl, "https://example.invalid/hook");
  } finally {
    clean(home);
  }
});

test("serve reports a port that another program is using", async () => {
  const home = tempDir();
  const port = await freePort();
  const blocker = createServer();
  await new Promise((resolve) => blocker.listen(port, "127.0.0.1", resolve));
  try {
    const child = startCli(["serve"], { BOARD_SYNC_HOME: home, BOARD_SYNC_PORT: String(port) });
    const code = await new Promise((resolve) => child.on("close", resolve));
    assert.equal(code, 4);
  } finally {
    blocker.close();
    clean(home);
  }
});

test("start is safe to run twice and uninstall keeps data by default", async () => {
  const home = tempDir();
  const port = await freePort();
  const env = { BOARD_SYNC_HOME: home, BOARD_SYNC_PORT: String(port) };
  try {
    writeFileSync(path.join(home, "keep.txt"), "keep me");
    const first = await runCli(["start", "--json"], env);
    assert.equal(first.code, 0, first.stderr + first.stdout);
    await waitFor(`http://127.0.0.1:${port}/api/session`);
    const second = await runCli(["start", "--json"], env);
    assert.equal(second.code, 0, second.stderr + second.stdout);
    assert.equal(JSON.parse(second.stdout).alreadyRunning, true);

    const removed = await runCli(["uninstall", "--json"], env);
    assert.equal(removed.code, 0, removed.stderr + removed.stdout);
    assert.equal(JSON.parse(removed.stdout).dataKept, true);
    assert.equal(existsSync(path.join(home, "keep.txt")), true);

    const again = await runCli(["uninstall", "--json"], env);
    assert.equal(again.code, 0, again.stderr + again.stdout);
  } finally {
    await runCli(["uninstall", "--delete-data", "--json"], env);
    clean(home);
  }
});

test("demo mode uses a separate folder and can start twice", async () => {
  const home = tempDir();
  const demoHome = tempDir("demo-home-");
  const port = await freePort();
  const demoPort = await freePort();
  const env = {
    BOARD_SYNC_HOME: home,
    BOARD_SYNC_DEMO_HOME: demoHome,
    BOARD_SYNC_PORT: String(port),
    BOARD_SYNC_DEMO_PORT: String(demoPort),
  };
  try {
    writeFileSync(path.join(home, "board.json"), JSON.stringify({ keep: true }));
    const first = await runCli(["demo", "--json"], env);
    assert.equal(first.code, 0, first.stderr + first.stdout);
    const started = JSON.parse(first.stdout);
    const session = await (await waitFor(`http://127.0.0.1:${demoPort}/api/session`)).json();
    assert.equal(session.demo, true);
    assert.equal(session.mode, "demo");
    const second = await runCli(["demo", "--json"], env);
    assert.equal(second.code, 0, second.stderr + second.stdout);
    assert.equal(readFileSync(path.join(home, "board.json"), "utf8").includes("keep"), true);
    if (started.pid) {
      try {
        process.kill(started.pid);
      } catch {
        // already stopped
      }
    }
  } finally {
    clean(home);
    clean(demoHome);
  }
});
