import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { FAIL, NODE, NOT_READY, OK, PORT, USAGE, nodeProblem } from "./exit.mjs";
import { ensureDir } from "./files.mjs";
import { createBoardServer, listen } from "./http.mjs";
import { runNpm } from "./npm.mjs";
import { HOST, ROOT, boardUrl, dataDir, portNumber } from "./paths.mjs";
import { secretStatus, writeSecrets } from "./secrets.mjs";
import {
  clearPid,
  installLoginService,
  loginServiceConflict,
  loginServiceInstalled,
  pidAlive,
  readPid,
  removeLoginService,
  restartLoginService,
  saveBoardPort,
  startBackground,
  startLoginService,
  stopPid,
} from "./service.mjs";
import { BoardError, readBoard, readSync, recordSyncResult, setSettings, upsertItems } from "./store.mjs";

function say(json, payload, text) {
  if (json) console.log(JSON.stringify(payload));
  else console.log(text);
}

function fail(json, code, message) {
  if (json) console.log(JSON.stringify({ ok: false, error: message }));
  else console.error(message);
  return code;
}

function portState(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: HOST, port });
    socket.setTimeout(500);
    socket.on("connect", () => {
      socket.end();
      resolve("busy");
    });
    socket.on("timeout", () => {
      socket.destroy();
      resolve("busy");
    });
    socket.on("error", () => resolve("free"));
  });
}

async function boardHealth(port, demo = false) {
  try {
    const suffix = demo ? "/api/session?demo=1" : "/api/session";
    const res = await fetch(`${boardUrl(port)}${suffix}`, { signal: AbortSignal.timeout(800) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function built() {
  return existsSync(path.join(ROOT, "dist", "index.html"));
}

async function waitForBoard(port, demo = false) {
  for (let i = 0; i < 40; i++) {
    if (await boardHealth(port, demo)) return true;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return false;
}

async function waitForPortFree(port) {
  for (let i = 0; i < 40; i++) {
    if ((await portState(port)) === "free") return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

export async function serve({ demo = false } = {}) {
  const problem = nodeProblem();
  if (problem) {
    console.error(problem);
    return NODE;
  }
  if (!built()) {
    console.error("The board is not built yet. Run the install command.");
    return NOT_READY;
  }
  const liveDir = dataDir();
  const demoDir = dataDir({ demo: true });
  const dir = demo ? demoDir : liveDir;
  const port = portNumber({ demo });
  ensureDir(dir);
  if (!demo) saveBoardPort(port);
  const state = await portState(port);
  if (state === "busy") {
    const health = await boardHealth(port, demo);
    if (health && Boolean(health.demo) === demo) {
      console.log(`Board Sync is already running at ${boardUrl(port)}${demo ? "/?demo=1" : ""}`);
      return OK;
    }
    console.error(`Port ${port} is already in use by another program. Close that program, or set ${demo ? "BOARD_SYNC_DEMO_PORT" : "BOARD_SYNC_PORT"} to a free port.`);
    return PORT;
  }
  const server = createBoardServer({
    liveDir,
    demoDir,
    port,
    demoOnly: demo,
    livePort: portNumber(),
  });
  await listen(server, port);
  ensureDir(dir);
  const { writePid } = await import("./service.mjs");
  writePid(dir, process.pid);
  const stop = () => {
    server.close();
    clearPid(dir);
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  console.log(`Board Sync running at ${boardUrl(port)}${demo ? "/?demo=1" : ""}`);
  return new Promise(() => {});
}

async function install(json) {
  runNpm(["install"], { json });
  runNpm(["run", "build"], { json });
  const dir = dataDir();
  ensureDir(dir);
  readBoard(dir);
  say(json, { ok: true, dataDir: dir, url: boardUrl(portNumber()) }, `Installed. Data folder: ${dir}`);
  return OK;
}

async function enable(json) {
  if (!built()) return fail(json, NOT_READY, "Run the install command first.");
  const conflict = loginServiceConflict();
  if (conflict) return fail(json, FAIL, conflict);
  const port = portNumber();
  const health = await boardHealth(port);
  if (!health && (await portState(port)) === "busy") {
    return fail(json, PORT, `Port ${port} is already in use by another program.`);
  }
  try {
    saveBoardPort(port);
    installLoginService();
  } catch (error) {
    return fail(json, FAIL, error instanceof Error ? error.message : "Could not set Board Sync to start at login.");
  }
  if (process.platform === "linux" || process.platform === "darwin") {
    if (await boardHealth(port)) {
      stopPid(dataDir());
      await waitForPortFree(port);
    }
    try {
      startLoginService();
    } catch {
      startBackground();
    }
  } else if (!(await boardHealth(port))) {
    startBackground();
  }
  if (!(await waitForBoard(port))) {
    startBackground();
    if (!(await waitForBoard(port))) return fail(json, FAIL, "Board Sync was set to start at login, but it did not start.");
  }
  say(json, { ok: true, url: boardUrl(port), login: true }, `Board Sync will start at login. Open ${boardUrl(port)}`);
  return OK;
}

async function startNow(json, demo) {
  if (!built()) return fail(json, NOT_READY, "Run the install command first.");
  const port = portNumber({ demo });
  const health = await boardHealth(port, demo);
  if (health && Boolean(health.demo) === demo) {
    say(json, { ok: true, url: `${boardUrl(port)}${demo ? "/?demo=1" : ""}`, alreadyRunning: true }, `Already running at ${boardUrl(port)}${demo ? "/?demo=1" : ""}`);
    return OK;
  }
  if ((await portState(port)) === "busy") {
    return fail(json, PORT, `Port ${port} is already in use by another program.`);
  }
  if (demo) {
    rmSync(dataDir({ demo: true }), { recursive: true, force: true });
    const child = spawn(process.execPath, [path.join(ROOT, "bin", "board-sync.mjs"), "serve", "--demo"], {
      detached: true,
      stdio: "ignore",
      env: process.env,
      windowsHide: true,
    });
    child.unref();
    if (!(await waitForBoard(port, true))) return fail(json, FAIL, "The demo did not start.");
    say(json, { ok: true, url: `${boardUrl(port)}/?demo=1`, pid: child.pid }, `Demo running at ${boardUrl(port)}/?demo=1`);
    return OK;
  }
  saveBoardPort(port);
  startBackground();
  if (!(await waitForBoard(port))) return fail(json, FAIL, "Board Sync did not start.");
  say(json, { ok: true, url: boardUrl(port) }, `Running at ${boardUrl(port)}`);
  return OK;
}

async function status(json) {
  const problem = nodeProblem();
  const port = portNumber();
  const dir = dataDir();
  const health = problem ? null : await boardHealth(port);
  const payload = {
    ok: Boolean(health),
    node: process.versions.node,
    nodeOk: !problem,
    running: Boolean(health),
    url: boardUrl(port),
    dataDir: dir,
    loginService: loginServiceInstalled(),
    webhook: secretStatus(dir),
    pid: readPid(dir),
    pidAlive: pidAlive(readPid(dir)),
  };
  if (json) console.log(JSON.stringify(payload));
  else {
    console.log(problem ?? `Node.js ${process.versions.node}`);
    console.log(health ? `Running at ${payload.url}` : "Not running");
    console.log(`Data folder: ${dir}`);
    console.log(payload.loginService ? "Starts at login" : "Does not start at login");
    console.log(payload.webhook.keyConfigured ? "Webhook key is saved" : "Webhook key is not saved yet");
  }
  if (problem) return NODE;
  return health ? OK : FAIL;
}

function latestTag() {
  const listed = spawnSync("git", ["tag", "--list", "v*", "--sort=-v:refname"], { cwd: ROOT, encoding: "utf8" });
  if (listed.status !== 0) throw new Error("Could not read release tags. This copy needs to be a git clone.");
  const tag = listed.stdout.split(/\r?\n/).map((line) => line.trim()).find(Boolean);
  if (!tag) throw new Error("No release tag was found. Ask for a tagged release, not the latest commit.");
  return tag;
}

async function update(json) {
  const fetch = spawnSync("git", ["fetch", "--tags", "--force"], { cwd: ROOT, encoding: "utf8" });
  if (fetch.status !== 0) return fail(json, FAIL, "Could not fetch releases. " + (fetch.stderr || "").trim());
  let tag;
  try {
    tag = latestTag();
  } catch (error) {
    return fail(json, FAIL, error instanceof Error ? error.message : "No release tag was found.");
  }
  const head = spawnSync("git", ["describe", "--tags", "--exact-match"], { cwd: ROOT, encoding: "utf8" });
  const current = head.status === 0 ? head.stdout.trim() : "";
  const wasRunning = Boolean(await boardHealth(portNumber()));
  if (current !== tag) {
    const checkout = spawnSync("git", ["checkout", "--detach", tag], { cwd: ROOT, encoding: "utf8" });
    if (checkout.status !== 0) return fail(json, FAIL, `Could not switch to ${tag}. ` + (checkout.stderr || "").trim());
  }
  runNpm(["install"], { json });
  runNpm(["run", "build"], { json });
  if (wasRunning) {
    const restarted = loginServiceInstalled() && restartLoginService();
    if (!restarted) {
      stopPid(dataDir());
      await waitForPortFree(portNumber());
      startBackground();
    }
    if (!(await waitForBoard(portNumber()))) return fail(json, FAIL, `Updated to ${tag}, but the board did not start again.`);
  }
  say(json, { ok: true, tag, dataDir: dataDir() }, `Updated to ${tag}. Your data folder was left in place.`);
  return OK;
}

async function uninstall(json, deleteData) {
  try {
    removeLoginService();
  } catch (error) {
    return fail(json, FAIL, error instanceof Error ? error.message : "Could not remove the login service.");
  }
  const dir = dataDir();
  stopPid(dir);
  await waitForPortFree(portNumber());
  const demoDir = dataDir({ demo: true });
  stopPid(demoDir);
  await waitForPortFree(portNumber({ demo: true }));
  if (deleteData) rmSync(dir, { recursive: true, force: true });
  say(
    json,
    { ok: true, dataKept: !deleteData, dataDir: dir },
    deleteData ? "Uninstalled and deleted the data folder." : `Uninstalled. Data was kept in ${dir}`,
  );
  return OK;
}

function readStdinOrArg(args) {
  const file = args.find((arg) => !arg.startsWith("--"));
  if (file && file !== "-") return readFileSync(file, "utf8");
  return readFileSync(0, "utf8");
}

export async function main(argv) {
  const json = argv.includes("--json");
  const args = argv.filter((arg) => arg !== "--json");
  const command = args[0] ?? "help";
  const problem = nodeProblem();
  if (problem && command !== "help") return fail(json, NODE, problem);

  try {
    if (command === "help" || command === "--help") {
      const text = `board-sync install
board-sync enable
board-sync start
board-sync serve
board-sync demo
board-sync status
board-sync update
board-sync uninstall [--delete-data]
board-sync set-webhook-url <https-url>
board-sync board
board-sync upsert <file|->
board-sync settings <file|->
board-sync sync-result <file|->`;
      say(json, { ok: true, help: text }, text);
      return OK;
    }
    if (command === "install") return install(json);
    if (command === "enable") return enable(json);
    if (command === "start") return startNow(json, false);
    if (command === "serve") return serve({ demo: args.includes("--demo") || process.env.BOARD_SYNC_DEMO === "1" });
    if (command === "demo") return startNow(json, true);
    if (command === "status") return status(json);
    if (command === "update") return update(json);
    if (command === "uninstall") return uninstall(json, args.includes("--delete-data"));
    if (command === "set-webhook-url") {
      const url = args[1];
      if (!url) return fail(json, USAGE, "Usage: board-sync set-webhook-url <https-url>");
      const statusNow = writeSecrets(dataDir(), { webhookUrl: url });
      say(json, { ok: true, urlConfigured: statusNow.urlConfigured, keyConfigured: statusNow.keyConfigured }, "Webhook URL saved. The key is not shown.");
      return OK;
    }
    if (command === "board") {
      const dir = dataDir();
      const payload = { ok: true, board: readBoard(dir), sync: readSync(dir) };
      say(json, payload, JSON.stringify({ board: payload.board, sync: payload.sync }, null, 2));
      return OK;
    }
    if (command === "upsert") {
      const body = JSON.parse(readStdinOrArg(args.slice(1)));
      const items = Array.isArray(body) ? body : body.items;
      if (!Array.isArray(items)) return fail(json, USAGE, "Send a JSON array of cards, or { items: [...] }.");
      const board = await upsertItems(dataDir(), items);
      say(json, { ok: true, board }, "Board updated.");
      return OK;
    }
    if (command === "settings") {
      const body = JSON.parse(readStdinOrArg(args.slice(1)));
      const board = await setSettings(dataDir(), body);
      say(json, { ok: true, board }, "Settings saved.");
      return OK;
    }
    if (command === "sync-result") {
      const body = JSON.parse(readStdinOrArg(args.slice(1)));
      if (body.status !== "ok" && body.status !== "failed") return fail(json, USAGE, "status must be ok or failed.");
      const sync = await recordSyncResult(dataDir(), body.status, typeof body.note === "string" ? body.note : "", typeof body.requestedAt === "string" ? body.requestedAt : undefined);
      say(json, { ok: true, sync }, "Sync result recorded.");
      return OK;
    }
    return fail(json, USAGE, `Unknown command: ${command}`);
  } catch (error) {
    if (error instanceof BoardError) return fail(json, FAIL, error.message);
    return fail(json, FAIL, error instanceof Error ? error.message : "Something went wrong.");
  }
}
