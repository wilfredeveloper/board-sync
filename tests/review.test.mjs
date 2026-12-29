import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { performKickoff, kickoffPayload } from "../server/kickoff.mjs";
import { portNumber } from "../server/paths.mjs";
import { cliPath, loginServiceConflict, renderServiceFile, serviceOwnedByThisClone } from "../server/service.mjs";
import { readBoard, setSettings, upsertItems } from "../server/store.mjs";
import { clean, freePort, runCli, tempDir, waitFor } from "./helpers.mjs";

function oneJson(stdout) {
  const text = stdout.endsWith("\n") ? stdout.slice(0, -1) : stdout;
  assert.equal(text.includes("\n"), false, stdout);
  return JSON.parse(text);
}

async function seed(dir, bot = { key: "harbor", name: "Harbor" }) {
  await setSettings(dir, { timezone: "UTC", companionName: "Companion", bots: [bot] });
  await upsertItems(dir, [
    {
      id: "book-ferry",
      title: "Book the ferry",
      ownerBot: bot.key,
      status: "pending",
      priority: "normal",
      summary: "Two seats.",
      nextStep: "Confirm names.",
    },
  ]);
}

test("unsupported Node versions are rejected and supported ones are accepted", async () => {
  const { nodeProblem } = await import("../server/exit.mjs");
  assert.equal(nodeProblem("20.19.0"), null);
  assert.notEqual(nodeProblem("20.0.0"), null);
});

test("a saved port is used when the environment does not set one", async () => {
  const home = tempDir();
  const port = await freePort();
  const previousHome = process.env.BOARD_SYNC_HOME;
  const previousPort = process.env.BOARD_SYNC_PORT;
  try {
    process.env.BOARD_SYNC_HOME = home;
    process.env.BOARD_SYNC_PORT = String(port);
    const started = await runCli(["start", "--json"], { BOARD_SYNC_HOME: home, BOARD_SYNC_PORT: String(port) });
    assert.equal(started.code, 0, started.stderr + started.stdout);
    oneJson(started.stdout);
    await waitFor(`http://127.0.0.1:${port}/api/session`);
    delete process.env.BOARD_SYNC_PORT;
    assert.equal(portNumber(), port);
    const status = await runCli(["status", "--json"], { BOARD_SYNC_HOME: home, BOARD_SYNC_PORT: "" });
    assert.equal(status.code, 0, status.stderr + status.stdout);
    assert.equal(oneJson(status.stdout).url, `http://127.0.0.1:${port}`);
  } finally {
    await runCli(["uninstall", "--delete-data", "--json"], { BOARD_SYNC_HOME: home, BOARD_SYNC_PORT: String(port) });
    if (previousHome === undefined) delete process.env.BOARD_SYNC_HOME;
    else process.env.BOARD_SYNC_HOME = previousHome;
    if (previousPort === undefined) delete process.env.BOARD_SYNC_PORT;
    else process.env.BOARD_SYNC_PORT = previousPort;
    clean(home);
  }
});

test("enable refuses a login service from another copy and leaves it unchanged", async () => {
  const home = tempDir();
  const serviceFile = path.join(tempDir(), "board-sync.service");
  const foreign = "ExecStart=/other/clone/bin/board-sync.mjs serve\n";
  writeFileSync(serviceFile, foreign);
  try {
    const result = await runCli(["enable", "--json"], {
      BOARD_SYNC_HOME: home,
      BOARD_SYNC_SERVICE_FILE: serviceFile,
    });
    assert.equal(result.code, 1);
    assert.match(oneJson(result.stdout).error, /different copy/);
    assert.equal(readFileSync(serviceFile, "utf8"), foreign);
  } finally {
    clean(home);
    clean(path.dirname(serviceFile));
  }
});

test("a login service from this clone is recognised", () => {
  const body = renderServiceFile();
  assert.equal(serviceOwnedByThisClone(body), true);
  assert.equal(serviceOwnedByThisClone("ExecStart=/other/clone/bin/board-sync.mjs serve\n"), false);
  assert.equal(body.includes(cliPath()), true);
});

test("enable from the same clone is not refused as a foreign service", async () => {
  const home = tempDir();
  const dir = tempDir();
  const serviceFile = path.join(dir, "board-sync.service");
  writeFileSync(serviceFile, renderServiceFile());
  try {
    const result = await runCli(["enable", "--json"], {
      BOARD_SYNC_HOME: home,
      BOARD_SYNC_SERVICE_FILE: serviceFile,
    });
    const body = oneJson(result.stdout);
    assert.equal(String(body.error || "").includes("different copy"), false);
  } finally {
    await runCli(["uninstall", "--delete-data", "--json"], {
      BOARD_SYNC_HOME: home,
      BOARD_SYNC_SERVICE_FILE: serviceFile,
    });
    clean(home);
    clean(dir);
  }
});

test("json install and update print one document on stdout", async () => {
  const home = tempDir();
  try {
    const installed = await runCli(["install", "--json"], { BOARD_SYNC_HOME: home });
    assert.equal(installed.code, 0, installed.stderr + installed.stdout);
    assert.equal(oneJson(installed.stdout).ok, true);
    const updated = await runCli(["update", "--json"], { BOARD_SYNC_HOME: home });
    oneJson(updated.stdout);
    const help = await runCli(["help", "--json"]);
    assert.equal(help.code, 0, help.stderr);
    assert.equal(oneJson(help.stdout).ok, true);
  } finally {
    clean(home);
  }
});

test("kickoff moves the card before the webhook and keeps a later bot write", async () => {
  const dir = tempDir();
  const botId = "11111111-1111-4111-8111-111111111111";
  try {
    await seed(dir, { key: "harbor", name: "Harbor", id: botId });
    const board = await performKickoff(dir, "book-ferry", "Window seat", {
      post: async (_dir, payload) => {
        assert.equal(payload.ownerBot, "Harbor");
        assert.equal(payload.ownerBotKey, "harbor");
        assert.equal(payload.ownerBotId, botId);
        assert.equal(payload.action, "kickoff");
        assert.equal(payload.itemId, "book-ferry");
        const current = readBoard(dir).items[0];
        assert.equal(current.status, "in-progress");
        await upsertItems(dir, [{ id: "book-ferry", ifRevision: current.revision, summary: "Two seats, morning sailing." }]);
        return { ok: true };
      },
    });
    const item = board.items[0];
    assert.equal(item.status, "in-progress");
    assert.equal(item.summary, "Two seats, morning sailing.");
    assert.equal(item.history.some((entry) => /Kicked this off/.test(entry.note)), true);
  } finally {
    clean(dir);
  }
});

test("a failed kickoff webhook leaves the card unchanged", async () => {
  const dir = tempDir();
  try {
    await seed(dir);
    const before = readBoard(dir).items[0];
    await assert.rejects(
      () => performKickoff(dir, "book-ferry", "Window seat", { post: async () => ({ ok: false, error: "The companion bot could not be reached." }) }),
      (error) => error.status === 502 && /not changed/.test(error.message),
    );
    const after = readBoard(dir).items[0];
    assert.equal(after.status, "pending");
    assert.equal(after.revision, before.revision);
    assert.equal(after.summary, before.summary);
    assert.deepEqual(after.history, before.history);
  } finally {
    clean(dir);
  }
});

test("kickoff payload keeps the original fields", () => {
  const payload = kickoffPayload(
    { bots: [{ key: "harbor", name: "Harbor" }] },
    { id: "book-ferry", title: "Book the ferry", ownerBot: "harbor", nextStep: "Confirm names." },
    "Window seat",
  );
  assert.deepEqual(payload, {
    action: "kickoff",
    itemId: "book-ferry",
    title: "Book the ferry",
    ownerBot: "Harbor",
    ownerBotKey: "harbor",
    nextStep: "Confirm names.",
    note: "Window seat",
  });
});

test("login service conflict is empty when no file exists", () => {
  const previous = process.env.BOARD_SYNC_SERVICE_FILE;
  const dir = tempDir();
  process.env.BOARD_SYNC_SERVICE_FILE = path.join(dir, "missing.service");
  try {
    assert.equal(loginServiceConflict(), null);
  } finally {
    if (previous === undefined) delete process.env.BOARD_SYNC_SERVICE_FILE;
    else process.env.BOARD_SYNC_SERVICE_FILE = previous;
    clean(dir);
  }
});
