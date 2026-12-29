import { postToBot } from "./webhook.mjs";
import { BoardError, readBoard, recordKickoff, revertKickoff } from "./store.mjs";

export function kickoffPayload(board, item, note) {
  const bot = board.bots.find((row) => row.key === item.ownerBot);
  const payload = {
    action: "kickoff",
    itemId: item.id,
    title: item.title,
    ownerBot: bot?.name ?? item.ownerBot,
    ownerBotKey: item.ownerBot,
    nextStep: item.nextStep,
    note,
  };
  if (bot?.id) payload.ownerBotId = bot.id;
  return payload;
}

export async function performKickoff(dir, itemId, note, { demo = false, post = postToBot } = {}) {
  const board = readBoard(dir, { demo });
  const item = board.items.find((row) => row.id === itemId);
  if (!item) throw new BoardError(404, { error: "That card is not on the board." });
  const recorded = await recordKickoff(dir, itemId, note, { demo });
  if (demo) return recorded.board;
  let sent;
  try {
    sent = await post(dir, kickoffPayload(board, item, note));
  } catch (error) {
    sent = { ok: false, error: error instanceof Error ? error.message : "The companion bot could not be reached." };
  }
  if (!sent.ok) {
    const reverted = await revertKickoff(dir, itemId, recorded.revision, recorded.previous);
    const suffix = reverted
      ? " The card was not changed."
      : " The card had already changed, so that later change was kept.";
    throw new BoardError(502, { error: sent.error + suffix });
  }
  return readBoard(dir, { demo });
}
