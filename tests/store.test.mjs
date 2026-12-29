import assert from "node:assert/strict";
import { statSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { nodeProblem } from "../server/exit.mjs";
import { ROOT, dataDir } from "../server/paths.mjs";
import { secretStatus, writeSecrets } from "../server/secrets.mjs";
import { renderServiceFile } from "../server/service.mjs";
import { beginSync, readBoard, recordSyncResult, setSettings, upsertItems } from "../server/store.mjs";
import { clean, tempDir } from "./helpers.mjs";

test("old Node versions get a clear message", () => {
  assert.match(nodeProblem("18.20.0"), /\^20\.19\.0 \|\| >=22\.12\.0/);
  assert.match(nodeProblem("20.18.0"), /\^20\.19\.0 \|\| >=22\.12\.0/);
  assert.match(nodeProblem("21.7.0"), /\^20\.19\.0 \|\| >=22\.12\.0/);
  assert.match(nodeProblem("22.11.0"), /\^20\.19\.0 \|\| >=22\.12\.0/);
  assert.equal(nodeProblem("20.19.0"), null);
  assert.equal(nodeProblem("22.12.0"), null);
  assert.equal(nodeProblem("23.0.0"), null);
});

test("data folders stay outside the clone by default", () => {
  const previous = process.env.BOARD_SYNC_HOME;
  delete process.env.BOARD_SYNC_HOME;
  const dir = dataDir();
  if (previous === undefined) delete process.env.BOARD_SYNC_HOME;
  else process.env.BOARD_SYNC_HOME = previous;
  const relative = path.relative(ROOT, dir);
  assert.ok(relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative));
  assert.match(dir, /board-sync|BoardSync/);
});

test("the webhook key is stored with owner-only permissions and is not returned", () => {
  const dir = tempDir();
  try {
    const status = writeSecrets(dir, {
      webhookUrl: "https://example.invalid/hook",
      webhookKey: "secret-key-value",
    });
    assert.equal(status.keyConfigured, true);
    assert.equal(status.webhookUrl, "https://example.invalid/hook");
    assert.equal(JSON.stringify(status).includes("secret-key-value"), false);
    assert.equal(JSON.stringify(secretStatus(dir)).includes("secret-key-value"), false);
    if (process.platform !== "win32") {
      const mode = statSync(path.join(dir, "secrets.json")).mode & 0o777;
      assert.equal(mode, 0o600);
    }
  } finally {
    clean(dir);
  }
});

test("a stale bot write is refused and the newer card is kept", async () => {
  const dir = tempDir();
  try {
    await setSettings(dir, {
      timezone: "UTC",
      companionName: "Companion",
      bots: [{ key: "harbor", name: "Harbor" }],
    });
    await upsertItems(dir, [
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
    const first = readBoard(dir).items[0];
    await upsertItems(dir, [{ id: "book-ferry", ifRevision: first.revision, summary: "Two seats, morning sailing." }]);
    await assert.rejects(
      () => upsertItems(dir, [{ id: "book-ferry", ifRevision: first.revision, summary: "Stale write." }]),
      (error) => error.status === 409,
    );
    assert.equal(readBoard(dir).items[0].summary, "Two seats, morning sailing.");
  } finally {
    clean(dir);
  }
});

test("an accepted sync stays pending until the bot records a result", async () => {
  const dir = tempDir();
  try {
    const started = await beginSync(dir);
    await recordSyncResult(dir, "ok", "Board updated.", started.request.requestedAt);
    const sync = (await import("../server/store.mjs")).readSync(dir);
    assert.equal(sync.status, "ok");
    await assert.rejects(
      () => recordSyncResult(dir, "ok", "Old run.", "1999-01-01T00:00:00.000Z"),
      (error) => error.status === 409,
    );
  } finally {
    clean(dir);
  }
});

test("login service files quote paths and do not need admin", () => {
  const linux = renderServiceFile("linux");
  const mac = renderServiceFile("darwin");
  const windows = renderServiceFile("win32");
  assert.match(linux, /WantedBy=default\.target/);
  assert.match(linux, /ExecStart="/);
  assert.match(mac, /LaunchAgents|RunAtLoad/);
  assert.match(mac, /local\.board-sync/);
  assert.match(windows, /Board Sync/);
  assert.match(windows, /serve/);
  assert.match(linux, /BOARD_SYNC_PORT=/);
  assert.match(mac, /BOARD_SYNC_PORT/);
  assert.match(windows, /BOARD_SYNC_PORT=/);
  assert.doesNotMatch(windows, /Administrator|runas/i);
});
