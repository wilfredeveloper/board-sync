export const STATUSES = ["pending", "waiting-on-you", "in-progress", "done"];
export const STATUS_LABEL = {
  pending: "Pending",
  "waiting-on-you": "Waiting on you",
  "in-progress": "In progress",
  done: "Done",
};
const OWNER = "owner";

export function isMove(v) {
  if (typeof v !== "object" || v === null) return false;
  return (
    STATUSES.includes(v.status) &&
    (v.id === undefined || typeof v.id === "string") &&
    (v.order == null || (Array.isArray(v.order) && v.order.every((id) => typeof id === "string")))
  );
}

export function applyMove(board, move, now) {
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

export function isStatusChange(v) {
  if (typeof v !== "object" || v === null) return false;
  return (v.status === "done" || v.status === "pending") && (v.note === undefined || (typeof v.note === "string" && v.note.length <= 500));
}

export function applyStatus(board, id, change, now) {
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

export function applyKickoff(board, id, note, now, ownerBotName) {
  const text = `Kicked this off from the board and pinged ${ownerBotName}.${note ? ` Note: ${note}` : ""}`;
  const items = board.items.map((item) => {
    if (item.id !== id) return item;
    const history = [...item.history, { at: now, by: OWNER, note: text }];
    if (item.status === "in-progress") return { ...item, updatedAt: now, revision: item.revision + 1, history };
    const { position: _old, ...rest } = item;
    return { ...rest, status: "in-progress", updatedAt: now, revision: item.revision + 1, history };
  });
  return { ...board, updatedAt: now, items };
}
