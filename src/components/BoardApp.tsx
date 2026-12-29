import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { apiFetch } from "@/lib/client";
import { deadlineState, formatWhen, relativeTime } from "@/lib/dates";
import type { Board, Bot, Item, Status } from "@/lib/types";
import { BoardColumns } from "./BoardColumns";
import { BotAvatar } from "./BotBadge";
import { ItemDetail } from "./ItemDetail";
import { SetupScreen } from "./SetupScreen";
import { SyncControl } from "./SyncControl";

const SOON_WINDOW_DAYS = 7;

function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}

function needsAttention(item: Item, now: number, timeZone: string): boolean {
  if (item.status === "done") return false;
  if (item.priority === "urgent") return true;
  return item.deadline !== null && deadlineState(item.deadline, now, timeZone).days <= SOON_WINDOW_DAYS;
}

function matchesSearch(item: Item, query: string, bots: Map<string, Bot>): boolean {
  if (!query) return true;
  const name = (key: string) => (key === "owner" ? "You" : (bots.get(key)?.name ?? key));
  const haystack = [item.title, item.summary, item.nextStep, name(item.ownerBot), ...item.history.map((h) => h.note)]
    .join("\n")
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

interface Session {
  mode: "setup" | "board" | "demo";
  demo: boolean;
  demoOnly: boolean;
  companionName: string | null;
  urlConfigured: boolean;
  webhookUrl: string | null;
  liveUrl: string;
}

export function BoardApp() {
  const [session, setSession] = useState<Session | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [toast, setToast] = useState<{ tone: "ok" | "error"; text: string; id: number } | null>(null);
  const [query, setQuery] = useState("");
  const [botFilter, setBotFilter] = useState("");
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const now = useNow();
  const saving = useRef(false);

  const showToast = (tone: "ok" | "error", text: string) => setToast({ tone, text, id: Date.now() });
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const loadSession = useCallback(async () => {
    try {
      const res = await apiFetch("/api/session");
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Could not open the board.");
      setSession(body as Session);
      setSessionError(null);
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : "Could not open the board.");
    }
  }, []);

  const refresh = useCallback(async (next?: Board) => {
    if (next) {
      setBoard(next);
      setWarning(null);
      return;
    }
    if (saving.current) return;
    try {
      const res = await apiFetch("/api/board");
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Could not load the board.");
      setBoard(body as Board);
      setWarning(null);
    } catch (error) {
      setWarning(error instanceof Error ? error.message : "Could not load the board.");
    }
  }, []);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    if (!session || session.mode === "setup") return;
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [session, refresh]);

  const save = async (url: string, body: unknown) => {
    saving.current = true;
    setMoveError(null);
    try {
      const res = await apiFetch(url, { method: "POST", body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not save.");
      setBoard(data as Board);
    } catch (error) {
      setMoveError(error instanceof Error ? error.message : "Could not save.");
      await refresh();
    } finally {
      saving.current = false;
    }
  };

  const bots = useMemo(() => new Map((board?.bots ?? []).map((bot) => [bot.key, bot])), [board]);

  if (sessionError) {
    return <p className="grid min-h-dvh place-items-center px-6 text-center text-stone-600">{sessionError}</p>;
  }
  if (!session) {
    return <p className="grid min-h-dvh place-items-center text-stone-600">Opening the board…</p>;
  }
  if (session.mode === "setup") {
    return <SetupScreen urlConfigured={session.urlConfigured} onConnected={() => void loadSession()} />;
  }
  if (!board) {
    return (
      <p className="grid min-h-dvh place-items-center px-6 text-center text-stone-600">
        {warning ?? "Loading the board…"}
      </p>
    );
  }

  const timeZone = board.timezone || "UTC";
  const open = board.items.filter((item) => item.status !== "done");
  const urgent = open.filter((item) => needsAttention(item, now, timeZone)).length;
  const waiting = open.filter((item) => item.status === "waiting-on-you").length;
  const filtered = query.trim() !== "" || botFilter !== "" || urgentOnly;
  const isVisible = (item: Item) =>
    (!botFilter || item.ownerBot === botFilter || item.collaboratorBots.includes(botFilter)) &&
    (!urgentOnly || needsAttention(item, now, timeZone)) &&
    matchesSearch(item, query.trim(), bots);
  const openItem = openId ? board.items.find((item) => item.id === openId) : undefined;
  const perBot = board.bots
    .map((bot) => ({
      bot,
      owned: open.filter((item) => item.ownerBot === bot.key).length,
    }))
    .filter((row) => row.owned > 0 || row.bot.key === botFilter);

  return (
    <div className="flex h-dvh flex-col">
      {session.demo && (
        <div className="bg-amber-300 px-4 py-2 text-center text-sm font-semibold text-stone-900" data-testid="demo-banner">
          Demo — made-up bots and tasks. Nothing here is real. Buttons talk to a simulated bot.
        </div>
      )}
      <header className="shrink-0 px-4 pt-4 pb-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.02em]">Board Sync</h1>
          <p className="text-sm text-stone-600 tabular-nums">
            <b className="font-semibold text-stone-900">{open.length}</b> pending
            <span className="mx-1.5 text-stone-400">·</span>
            <b className="font-semibold text-amber-800">{waiting}</b> waiting on you
            <span className="mx-1.5 text-stone-400">·</span>
            <b className="font-semibold text-emerald-800">{board.items.length - open.length}</b> done
          </p>
          <p className="text-xs text-stone-500">Updated {relativeTime(board.updatedAt, now, timeZone)}</p>
          <label className="relative w-full sm:ml-auto sm:w-72">
            <span className="sr-only">Search</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search everything"
              className="h-9 w-full rounded-lg border border-stone-300 bg-white px-3 text-base placeholder:text-stone-500 focus:border-stone-500 focus:ring-2 focus:ring-amber-300/60 focus:outline-none sm:text-sm"
            />
          </label>
        </div>

        <SyncControl companionName={board.companionName ?? "your companion bot"} timeZone={timeZone} onCompleted={() => void refresh()} />

        {session.demo && (
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className="h-8 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium"
              onClick={() => {
                void apiFetch("/api/demo", { method: "POST", body: "{}" }).then(() =>
                  showToast("ok", "The next kickoff will fail, so you can see the error. The card will stay put."),
                );
              }}
            >
              Make the next kickoff fail
            </button>
            <a href={session.demoOnly ? session.liveUrl : "/"} className="inline-flex h-8 items-center text-xs font-medium underline underline-offset-4">
              Leave the demo
            </a>
          </div>
        )}

        <div role="group" aria-label="Filters" className="mt-3 flex items-center gap-1.5 overflow-x-auto py-0.5">
          <Chip active={urgentOnly} onClick={() => setUrgentOnly(!urgentOnly)}>
            Urgent or due soon {urgent}
          </Chip>
          {perBot.map(({ bot, owned }) => (
            <Chip key={bot.key} active={botFilter === bot.key} onClick={() => setBotFilter(botFilter === bot.key ? "" : bot.key)}>
              <BotAvatar botKey={bot.key} name={bot.name} size="sm" />
              {bot.name} {owned}
            </Chip>
          ))}
          {filtered && (
            <button type="button" onClick={() => { setQuery(""); setBotFilter(""); setUrgentOnly(false); }} className="h-8 px-2 text-sm underline">
              Clear filters
            </button>
          )}
        </div>
        {warning && <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm">{warning}</p>}
        {moveError && <p role="alert" className="mt-3 text-sm text-red-800">Your move wasn&apos;t saved: {moveError}</p>}
      </header>

      <main className="flex min-h-0 flex-1 flex-col">
        <BoardColumns
          items={board.items}
          isVisible={isVisible}
          filtered={filtered}
          bots={bots}
          now={now}
          timeZone={timeZone}
          onMove={(move) => void save("/api/board", move)}
          onOpen={setOpenId}
        />
      </main>

      {openItem && (
        <ItemDetail
          item={openItem}
          bots={bots}
          now={now}
          timeZone={timeZone}
          onMove={(status: Status) => void save("/api/board", { id: openItem.id, status })}
          onSetStatus={async (change) => {
            const res = await apiFetch(`/api/items/${encodeURIComponent(openItem.id)}/status`, {
              method: "POST",
              body: JSON.stringify(change),
            });
            const data = await res.json();
            if (!res.ok) return data.error ?? "Could not save.";
            setBoard(data as Board);
            return null;
          }}
          onKickedOff={(next) => void refresh(next)}
          onToast={showToast}
          onClose={() => setOpenId(null)}
          toast={toast}
          onDismissToast={() => setToast(null)}
        />
      )}

      {toast && !openItem && (
        <div role={toast.tone === "error" ? "alert" : "status"} className="fixed inset-x-4 bottom-4 mx-auto max-w-md rounded-xl bg-stone-900 px-4 py-3 text-sm text-white shadow-xl">
          <div className="flex gap-3">
            <p className="flex-1">{toast.text}</p>
            <button type="button" onClick={() => setToast(null)} className="font-semibold underline">
              Dismiss
            </button>
          </div>
        </div>
      )}
      <span className="sr-only">{formatWhen(board.updatedAt, timeZone, true)}</span>
    </div>
  );
}

function Chip({ active, ...props }: { active: boolean } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-pressed={active}
      {...props}
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium whitespace-nowrap ${
        active ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white text-stone-700"
      }`}
    />
  );
}
