import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/client";
import { PRIORITY_LABEL, personName, safeHttpUrl } from "@/lib/board-ui";
import { deadlineState, formatWhen, relativeTime } from "@/lib/dates";
import { STATUSES, STATUS_LABEL, type Bot, type Item, type Status } from "@/lib/types";
import { BotAvatar } from "./BotBadge";

export function ItemDetail({
  item,
  bots,
  now,
  timeZone,
  onMove,
  onSetStatus,
  onKickedOff,
  onToast,
  onClose,
  toast,
  onDismissToast,
}: {
  item: Item;
  bots: Map<string, Bot>;
  now: number;
  timeZone: string;
  onMove: (status: Status) => void;
  onSetStatus: (change: { status: "done" | "pending"; note?: string }) => Promise<string | null>;
  onKickedOff: (board: BoardLike) => void;
  onToast: (tone: "ok" | "error", text: string) => void;
  onClose: () => void;
  toast: { tone: "ok" | "error"; text: string } | null;
  onDismissToast: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const toastRef = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState("");
  const [kicking, setKicking] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    if (!toast) return;
    toastRef.current?.scrollIntoView({ block: "end" });
  }, [toast]);

  const done = item.status === "done";
  const ownerName = personName(item.ownerBot, bots);
  const dl = item.deadline && !done ? deadlineState(item.deadline, now, timeZone) : null;

  const kickOff = async () => {
    if (kicking) return;
    setKicking(true);
    try {
      const res = await apiFetch("/api/kickoff", {
        method: "POST",
        body: JSON.stringify({ itemId: item.id, note: note.trim() }),
      });
      const body = await res.json();
      if (!res.ok) {
        onToast("error", body.error ?? "Kickoff failed. The card was not changed.");
        return;
      }
      setNote("");
      onToast("ok", `Kicked off. ${ownerName} has been pinged. Moved to In progress.`);
      onKickedOff(body.board);
    } catch {
      onToast("error", "Kickoff failed: the board could not be reached. The card was not changed.");
    } finally {
      setKicking(false);
    }
  };

  const toggleDone = async () => {
    if (saving) return;
    setSaving(true);
    const status = done ? "pending" : "done";
    const failed = await onSetStatus({ status, ...(note.trim() ? { note: note.trim() } : {}) });
    setSaving(false);
    if (failed) onToast("error", failed);
    else {
      setNote("");
      onToast("ok", status === "done" ? "Marked done" : "Reopened");
    }
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="detail-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-lg overflow-y-auto bg-white p-5 text-stone-900 shadow-2xl backdrop:bg-stone-900/30 sm:p-7"
    >
      <div className="flex items-start gap-4">
        <h2 id="detail-title" className="flex-1 font-display text-2xl font-semibold">
          {item.title}
        </h2>
        <button type="button" onClick={onClose} aria-label="Close" className="grid size-10 place-items-center rounded-full hover:bg-stone-100">
          ×
        </button>
      </div>
      <p className="mt-2 text-sm text-stone-600">
        {PRIORITY_LABEL[item.priority]} priority
        {dl ? ` · ${dl.label}` : ""}
        {item.deadline ? ` · ${formatWhen(item.deadline, timeZone)}` : ""}
      </p>
      <div role="group" aria-label="Move to" className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1 sm:grid-cols-4">
        {STATUSES.map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={status === item.status}
            onClick={() => status !== item.status && onMove(status)}
            className={`rounded-lg px-2 py-2 text-[13px] font-medium ${status === item.status ? "bg-white shadow-sm" : "text-stone-600"}`}
          >
            {STATUS_LABEL[status]}
          </button>
        ))}
      </div>
      <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
        <h3 className="text-sm font-semibold text-amber-800">Next step</h3>
        <p className="mt-1 text-[15px] font-medium">{item.nextStep}</p>
      </div>
      <label htmlFor="detail-note" className="mt-4 block text-sm font-medium">
        Add a note <span className="font-normal text-stone-500">(optional)</span>
      </label>
      <input
        id="detail-note"
        value={note}
        maxLength={500}
        onChange={(e) => setNote(e.target.value)}
        className="mt-1.5 h-10 w-full rounded-lg border border-stone-300 px-3"
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => void kickOff()} disabled={kicking} className="h-10 rounded-lg bg-stone-900 px-4 text-sm font-semibold text-white disabled:opacity-60">
          {kicking ? "Kicking off…" : "Kick off now"}
        </button>
        <button type="button" onClick={() => void toggleDone()} disabled={saving} className="h-10 rounded-lg border border-stone-300 px-4 text-sm font-semibold">
          {done ? "Reopen" : "Mark done"}
        </button>
      </div>
      <p className="mt-4 text-[15px] leading-relaxed text-stone-700">{item.summary}</p>
      <p className="mt-3 text-sm font-medium">{ownerName}</p>
      {item.links.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {item.links.map((link) => {
            const href = safeHttpUrl(link.url);
            return (
              <li key={link.url}>
                {href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer" className="text-sky-800 underline">
                    {link.label}
                  </a>
                ) : (
                  link.label
                )}
              </li>
            );
          })}
        </ul>
      )}
      <h3 className="mt-6 font-semibold">History</h3>
      <ol className="mt-3 space-y-3">
        {item.history.map((entry, index) => (
          <li key={index} className="flex gap-3">
            <BotAvatar botKey={entry.by} name={personName(entry.by, bots)} size="sm" />
            <div>
              <p className="text-xs text-stone-500">
                {personName(entry.by, bots)} · {formatWhen(entry.at, timeZone, true)}
              </p>
              <p className="text-sm">{entry.note}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-xs text-stone-500">Updated {relativeTime(item.updatedAt, now, timeZone)}</p>
      {toast && (
        <div ref={toastRef} role={toast.tone === "error" ? "alert" : "status"} className="mt-4 rounded-xl bg-stone-900 px-4 py-3 text-sm text-white">
          <div className="flex gap-3">
            <p className="flex-1">{toast.text}</p>
            <button type="button" onClick={onDismissToast} className="font-semibold underline">
              Dismiss
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}

type BoardLike = import("@/lib/types").Board;
