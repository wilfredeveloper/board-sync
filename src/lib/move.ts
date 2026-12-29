import { OWNER, STATUSES, STATUS_LABEL, type Board, type Item, type Status } from "./types";

export interface Move {
  status: Status;
  id?: string;
  order?: string[] | null;
}

export function isMove(v: unknown): v is Move {
  if (typeof v !== "object" || v === null) return false;
  const m = v as Move;
  return (
    STATUSES.includes(m.status) &&
    (m.id === undefined || typeof m.id === "string") &&
    (m.order == null || (Array.isArray(m.order) && m.order.every((id) => typeof id === "string")))
  );
}

export function applyMove(board: Board, move: Move, now: string): Board {
  let updatedAt = board.updatedAt;
  if (move.id !== undefined && !board.items.some((i) => i.id === move.id)) throw new Error(`no item "${move.id}"`);

  const items = board.items.map((original) => {
    let item = original;
    if (item.id === move.id && item.status !== move.status) {
      const note = `Moved this from ${STATUS_LABEL[item.status]} to ${STATUS_LABEL[move.status]} on the board.`;
      const { position: _old, ...rest } = item;
      item = {
        ...rest,
        status: move.status,
        updatedAt: now,
        revision: item.revision + 1,
        history: [...item.history, { at: now, by: OWNER, note }],
      };
      updatedAt = now;
    }
    if (item.status !== move.status || move.order === undefined) return item;
    const { position: _old, ...rest } = item;
    const index = move.order?.indexOf(item.id) ?? -1;
    if (index < 0) return { ...rest, revision: item.revision + (item.position === undefined ? 0 : 1) };
    if (item.position === index) return { ...rest, position: index };
    return { ...rest, position: index, revision: item.revision + 1 };
  });
  return { ...board, updatedAt, items };
}

export interface StatusChange {
  status: "done" | "pending";
  note?: string;
}

export function isStatusChange(v: unknown): v is StatusChange {
  if (typeof v !== "object" || v === null) return false;
  const c = v as StatusChange;
  return (
    (c.status === "done" || c.status === "pending") &&
    (c.note === undefined || (typeof c.note === "string" && c.note.length <= 500))
  );
}

export function applyStatus(board: Board, id: string, change: StatusChange, now: string): Board {
  const target = board.items.find((i) => i.id === id);
  if (!target) throw new Error(`no item "${id}"`);
  if (target.status === change.status) return board;
  const note = change.note?.trim() || (change.status === "done" ? "Marked done" : "Reopened");
  const items = board.items.map((item) => {
    if (item.id !== id) return item;
    const { position: _old, ...rest } = item;
    return {
      ...rest,
      status: change.status,
      updatedAt: now,
      revision: item.revision + 1,
      history: [...item.history, { at: now, by: OWNER, note }],
    };
  });
  return { ...board, updatedAt: now, items };
}

export function applyKickoff(board: Board, id: string, note: string, now: string, ownerBotName: string): Board {
  const text = `Kicked this off from the board and pinged ${ownerBotName}.${note ? ` Note: ${note}` : ""}`;
  const items = board.items.map((item) => {
    if (item.id !== id) return item;
    const history = [...item.history, { at: now, by: OWNER, note: text }];
    if (item.status === "in-progress") {
      return { ...item, updatedAt: now, revision: item.revision + 1, history };
    }
    const { position: _old, ...rest } = item;
    return { ...rest, status: "in-progress" as const, updatedAt: now, revision: item.revision + 1, history };
  });
  return { ...board, updatedAt: now, items };
}

export function columnItems(items: Item[], status: Status, timeZone: string): Item[] {
  const rank: Record<Item["priority"], number> = { urgent: 0, high: 1, normal: 2, low: 3 };
  const fallback = (a: Item, b: Item) => {
    if (status === "done") return Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.title.localeCompare(b.title);
    const da = a.deadline ? Date.parse(a.deadline.length === 10 ? a.deadline + "T23:59:59Z" : a.deadline) : Infinity;
    const db = b.deadline ? Date.parse(b.deadline.length === 10 ? b.deadline + "T23:59:59Z" : b.deadline) : Infinity;
    if (da !== db) return da < db ? -1 : 1;
    return rank[a.priority] - rank[b.priority] || a.title.localeCompare(b.title);
  };
  void timeZone;
  return items
    .filter((i) => i.status === status)
    .sort((a, b) => (a.position ?? -1) - (b.position ?? -1) || fallback(a, b));
}
