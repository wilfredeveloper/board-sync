import path from "node:path";
import { demoBoard, emptyBoard } from "../shared/demo-data.mjs";
import { applyKickoff, applyMove, applyStatus } from "../shared/move.mjs";
import { signature, syncPhase } from "../shared/sync-phase.mjs";
import { isTimeZone, sameEntry, validateBots, validateItem } from "../shared/validate.mjs";
import { readJson, writeJsonAtomic } from "./files.mjs";
import { withLock } from "./lock.mjs";

export class BoardError extends Error {
  constructor(status, body) {
    super(typeof body === "object" && body && body.error ? String(body.error) : "error");
    this.status = status;
    this.body = body;
  }
}

function nowIso() {
  return new Date().toISOString();
}

function boardFile(dir) {
  return path.join(dir, "board.json");
}

function syncFile(dir) {
  return path.join(dir, "sync.json");
}

function flagsFile(dir) {
  return path.join(dir, "flags.json");
}

export function ensureBoard(dir, { demo = false } = {}) {
  const current = readJson(boardFile(dir), null);
  if (current) return current;
  const board = demo ? demoBoard() : emptyBoard();
  writeJsonAtomic(boardFile(dir), board);
  if (demo) {
    writeJsonAtomic(syncFile(dir), {
      lastSyncedAt: board.updatedAt,
      status: "ok",
      note: "Demo sync. These tasks are made up.",
      lastAttemptAt: board.updatedAt,
    });
  }
  return board;
}

export function readBoard(dir, opts) {
  return ensureBoard(dir, opts);
}

function saveBoard(dir, board) {
  writeJsonAtomic(boardFile(dir), board);
  return board;
}

export function readSync(dir) {
  return readJson(syncFile(dir), {});
}

function writeSync(dir, data) {
  writeJsonAtomic(syncFile(dir), data);
  return data;
}

export async function moveCard(dir, move, opts) {
  return withLock(dir, () => {
    const previous = readBoard(dir, opts);
    return saveBoard(dir, applyMove(previous, move, nowIso()));
  });
}

export async function changeStatus(dir, id, change, opts) {
  return withLock(dir, () => {
    const previous = readBoard(dir, opts);
    if (!previous.items.some((item) => item.id === id)) throw new BoardError(404, { error: `no item "${id}"` });
    const next = applyStatus(previous, id, change, nowIso());
    return next === previous ? previous : saveBoard(dir, next);
  });
}

export async function recordKickoff(dir, id, note, opts) {
  return withLock(dir, () => {
    const previous = readBoard(dir, opts);
    const item = previous.items.find((row) => row.id === id);
    if (!item) throw new BoardError(404, { error: `no item "${id}"` });
    const bot = previous.bots.find((b) => b.key === item.ownerBot);
    const board = saveBoard(dir, applyKickoff(previous, id, note, nowIso(), bot?.name ?? item.ownerBot));
    return { board, previous: item, revision: board.items.find((row) => row.id === id).revision };
  });
}

export async function revertKickoff(dir, id, revision, previousItem) {
  return withLock(dir, () => {
    const board = readBoard(dir);
    const current = board.items.find((row) => row.id === id);
    if (!current || current.revision !== revision) return false;
    saveBoard(dir, {
      ...board,
      updatedAt: previousItem.updatedAt,
      items: board.items.map((row) => (row.id === id ? previousItem : row)),
    });
    return true;
  });
}

export async function beginSync(dir, opts) {
  return withLock(dir, () => {
    readBoard(dir, opts);
    const current = readSync(dir);
    if (syncPhase(current, Date.now()) === "pending") {
      throw new BoardError(409, { error: "A sync is already requested. Wait for it to finish." });
    }
    const requestedAt = nowIso();
    return writeSync(dir, {
      ...current,
      request: { requestedAt, delivery: "sending", previousCompletion: signature(current) },
    });
  });
}

export async function markSyncDelivery(dir, requestedAt, ok, error) {
  return withLock(dir, () => {
    const current = readSync(dir);
    if (current.request && current.request.requestedAt !== requestedAt) return current;
    return writeSync(dir, {
      ...current,
      request: {
        ...(current.request ?? { requestedAt, delivery: "sending" }),
        requestedAt,
        delivery: ok ? "accepted" : "failed",
        ...(ok ? {} : { error: error ?? "The companion bot could not be reached." }),
      },
    });
  });
}

export async function recordSyncResult(dir, status, note, requestedAt) {
  return withLock(dir, () => {
    const current = readSync(dir);
    if (requestedAt && current.request && current.request.requestedAt !== requestedAt) {
      throw new BoardError(409, { error: "That sync request is no longer the open one. Read the board and record the current request." });
    }
    const at = nowIso();
    return writeSync(dir, {
      ...current,
      lastSyncedAt: status === "ok" ? at : (current.lastSyncedAt ?? null),
      status,
      note: note.trim() || (status === "ok" ? "Sync finished." : "Sync failed."),
      lastAttemptAt: at,
    });
  });
}

export async function finishDemoSyncIfDue(dir) {
  const data = readSync(dir);
  if (!data.request || data.request.delivery !== "accepted") return readSync(dir);
  if (syncPhase(data, Date.now()) !== "pending") return data;
  if (Date.now() - Date.parse(data.request.requestedAt) < 2000) return data;
  await withLock(dir, () => {
    const board = readBoard(dir, { demo: true });
    const target = board.items.find((item) => item.id === "demo-receipt-folder");
    if (target && !target.history.some((h) => h.note.includes("Demo sync checked this card"))) {
      const at = nowIso();
      const updated = {
        ...target,
        updatedAt: at,
        revision: target.revision + 1,
        summary: "Made-up household receipts. The demo sync just checked this folder.",
        history: [...target.history, { at, by: "demo-ledger", note: "Demo sync checked this card. Nothing here is real." }],
      };
      saveBoard(dir, { ...board, updatedAt: at, items: board.items.map((item) => (item.id === updated.id ? updated : item)) });
    }
  });
  return recordSyncResult(dir, "ok", "Demo sync finished. These tasks are made up.", data.request.requestedAt);
}

function stripRevision(item) {
  const { revision: _revision, ...rest } = item;
  return rest;
}

export async function upsertItems(dir, patches, opts) {
  return withLock(dir, () => {
    const board = readBoard(dir, opts);
    const byId = new Map(board.items.map((item) => [item.id, item]));
    const conflicts = [];
    const nextItems = new Map(byId);

    for (const [index, patch] of patches.entries()) {
      if (typeof patch !== "object" || patch === null || typeof patch.id !== "string") {
        throw new BoardError(400, { error: `items[${index}] needs an id` });
      }
      const incomingHistory = patch.history ?? [];
      if (!Array.isArray(incomingHistory)) throw new BoardError(400, { error: `"${patch.id}": history must be an array of new entries` });
      const existing = byId.get(patch.id);
      if (existing) {
        if (patch.ifRevision !== existing.revision) {
          conflicts.push({ id: existing.id, revision: existing.revision });
          continue;
        }
        if (patch.createdAt !== undefined && patch.createdAt !== existing.createdAt) {
          throw new BoardError(400, { error: `"${patch.id}": createdAt cannot change` });
        }
        const updated = { ...existing };
        const fields = ["title", "ownerBot", "collaboratorBots", "status", "priority", "deadline", "summary", "nextStep", "links"];
        let statusChanged = false;
        for (const field of fields) {
          if (patch[field] !== undefined) {
            if (field === "status" && patch.status !== existing.status) statusChanged = true;
            updated[field] = patch[field];
          }
        }
        if (statusChanged) delete updated.position;
        for (const entry of incomingHistory) {
          const stored = existing.history.find((old) => old.at === entry.at && old.by === entry.by);
          if (stored && stored.note !== entry.note) {
            throw new BoardError(400, { error: `"${patch.id}": history entries are appended, never rewritten` });
          }
        }
        const appended = incomingHistory.filter((entry) => !existing.history.some((old) => sameEntry(old, entry)));
        updated.history = [...existing.history, ...appended];
        updated.updatedAt = typeof patch.updatedAt === "string" ? patch.updatedAt : nowIso();
        updated.revision = existing.revision + 1;
        const errors = validateItem(stripRevision(updated), board.bots);
        if (errors.length) throw new BoardError(400, { error: `"${patch.id}": ${errors.join("; ")}` });
        nextItems.set(updated.id, updated);
      } else {
        if (patch.ifRevision !== undefined && patch.ifRevision !== 0) {
          conflicts.push({ id: patch.id, revision: 0 });
          continue;
        }
        const created = {
          id: patch.id,
          title: String(patch.title ?? ""),
          ownerBot: String(patch.ownerBot ?? ""),
          collaboratorBots: Array.isArray(patch.collaboratorBots) ? patch.collaboratorBots : [],
          status: patch.status,
          priority: patch.priority,
          deadline: patch.deadline ?? null,
          summary: String(patch.summary ?? ""),
          nextStep: String(patch.nextStep ?? ""),
          links: Array.isArray(patch.links) ? patch.links : [],
          createdAt: typeof patch.createdAt === "string" ? patch.createdAt : nowIso(),
          updatedAt: typeof patch.updatedAt === "string" ? patch.updatedAt : nowIso(),
          history: incomingHistory,
          revision: 1,
        };
        const errors = validateItem(stripRevision(created), board.bots);
        if (errors.length) throw new BoardError(400, { error: `"${patch.id}": ${errors.join("; ")}` });
        nextItems.set(created.id, created);
      }
    }

    if (conflicts.length) {
      throw new BoardError(409, {
        error: "A card changed after this write was prepared. Read the board again and retry with the new revision.",
        conflicts,
      });
    }
    return saveBoard(dir, { ...board, updatedAt: nowIso(), items: [...nextItems.values()] });
  });
}

export async function setSettings(dir, input, opts) {
  return withLock(dir, () => {
    const board = readBoard(dir, opts);
    const timezone = input.timezone === undefined ? board.timezone : input.timezone;
    const bots = input.bots === undefined ? board.bots : input.bots;
    if (typeof timezone !== "string" || !isTimeZone(timezone)) {
      throw new BoardError(400, { error: "timezone must be a real time zone name, such as Europe/Lisbon" });
    }
    const botErrors = validateBots(bots);
    if (botErrors.length) throw new BoardError(400, { error: botErrors.join("; ") });
    const companionName =
      input.companionName === undefined
        ? board.companionName
        : input.companionName === null
          ? null
          : typeof input.companionName === "string" && input.companionName.trim()
            ? input.companionName.trim().slice(0, 80)
            : null;
    if (input.companionName !== undefined && input.companionName !== null && companionName === null) {
      throw new BoardError(400, { error: "companionName must be a short name" });
    }
    for (const item of board.items) {
      const errors = validateItem(stripRevision(item), bots);
      if (errors.length) throw new BoardError(400, { error: `existing item "${item.id}" would be invalid: ${errors.join("; ")}` });
    }
    return saveBoard(dir, { ...board, timezone, bots, companionName, updatedAt: nowIso() });
  });
}

export function readFlags(dir) {
  return readJson(flagsFile(dir), {});
}

export function writeFlags(dir, flags) {
  writeJsonAtomic(flagsFile(dir), flags);
}
