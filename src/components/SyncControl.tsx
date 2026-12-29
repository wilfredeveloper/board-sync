import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/client";
import { formatWhen } from "@/lib/dates";
import { syncPhase, type SyncData, type SyncPhase } from "@/lib/sync-phase";

export function SyncControl({
  companionName,
  timeZone,
  onCompleted,
}: {
  companionName: string;
  timeZone: string;
  onCompleted: () => void;
}) {
  const [data, setData] = useState<SyncData | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previous = useRef<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch("/api/sync");
    const body = await res.json();
    if (!res.ok && !body.data) {
      setError(body.error ?? "Could not read sync status.");
      return;
    }
    const next = (body.data ?? {}) as SyncData;
    const recorded = next.status ? JSON.stringify([next.lastSyncedAt, next.lastAttemptAt, next.status, next.note]) : "";
    if (previous.current !== null && recorded !== previous.current && recorded) onCompleted();
    previous.current = recorded;
    setData(next);
    setNow(typeof body.now === "number" ? body.now : Date.now());
    setError(null);
  }, [onCompleted]);

  const phase: SyncPhase = syncPhase(data, now);
  const pending = sending || phase === "pending";

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      setNow(Date.now());
      if (!document.hidden) void load();
    }, pending ? 1500 : 4000);
    return () => window.clearInterval(timer);
  }, [load, pending]);

  async function start() {
    if (pending) return;
    setSending(true);
    setError(null);
    try {
      const res = await apiFetch("/api/sync", { method: "POST", body: "{}" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Sync request failed.");
      if (body.data) setData(body.data as SyncData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sync request failed.");
    } finally {
      setSending(false);
      void load();
    }
  }

  let label = "Checking sync…";
  if (sending) label = "Requesting sync…";
  else if (phase === "pending") label = "Sync requested";
  else if (phase === "timeout") label = "No result yet";
  else if (phase === "ok") label = "Sync finished";
  else if (phase === "failed") label = "Sync failed";
  else if (phase === "request-failed") label = "Sync request failed";
  else if (phase === "none") label = "Not synced yet";

  const detail =
    phase === "pending"
      ? `Waiting for ${companionName} to finish. Being accepted is not the same as finished.`
      : phase === "timeout"
        ? "No sync result after about 15 minutes. You can retry."
        : phase === "request-failed"
          ? (data?.request?.error ?? "")
          : (data?.note ?? "");

  const retry = phase === "timeout" || phase === "failed" || phase === "request-failed" || Boolean(error);

  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-stone-600" data-testid="sync-control">
      <button
        type="button"
        onClick={() => void start()}
        disabled={pending}
        className="inline-flex h-8 items-center rounded-lg border border-stone-300 bg-white px-3 text-[13px] font-medium disabled:opacity-60"
      >
        {pending ? "Sync requested" : retry ? "Retry sync" : "Sync now"}
      </button>
      <span data-testid="last-synced">
        {data?.lastSyncedAt ? `Last synced ${formatWhen(data.lastSyncedAt, timeZone, true)}` : "Last synced: not recorded yet"}
      </span>
      <span role="status" className="font-medium text-stone-800" data-testid="sync-phase">
        {label}
      </span>
      {detail && <span className="max-w-xl">{detail}</span>}
      {error && (
        <span role="alert" className="text-red-800">
          {error}
        </span>
      )}
    </div>
  );
}
