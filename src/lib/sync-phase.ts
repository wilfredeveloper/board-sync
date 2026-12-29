export const SYNC_TIMEOUT_MS = 15 * 60_000;

export interface SyncRequest {
  requestedAt: string;
  delivery: "sending" | "accepted" | "failed";
  error?: string;
  previousCompletion?: string | null;
}

export interface SyncData {
  lastSyncedAt?: string | null;
  status?: "ok" | "failed";
  note?: string;
  lastAttemptAt?: string;
  request?: SyncRequest;
}

export function isSyncTime(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) && Number.isFinite(Date.parse(v));
}

export function completionAt(data: SyncData | null | undefined): string | null {
  if (!data) return null;
  if (data.status === "failed") return data.lastAttemptAt ?? null;
  if (data.status === "ok") {
    const a = data.lastSyncedAt ?? null;
    const b = data.lastAttemptAt ?? null;
    if (a && b) return Date.parse(b) > Date.parse(a) ? b : a;
    return a ?? b;
  }
  return null;
}

function completedAfterRequest(data: SyncData): boolean {
  const request = data.request;
  const completed = completionAt(data);
  if (!request || !completed) return false;
  const c = Date.parse(completed);
  const r = Date.parse(request.requestedAt);
  if (c > r) return true;
  const wholeSeconds = /^.{19}(?:Z|[+-]\d{2}:?\d{2})$/.test(completed);
  if (wholeSeconds && request.previousCompletion !== undefined) {
    return signature(data) !== request.previousCompletion && c + 1000 > r;
  }
  return false;
}

export function signature(data: SyncData | null): string | null {
  if (!data || !data.status) return null;
  return JSON.stringify([data.lastSyncedAt ?? null, data.status, data.lastAttemptAt ?? null, data.note ?? ""]);
}

export type SyncPhase = "none" | "ok" | "failed" | "pending" | "timeout" | "request-failed";

export function syncPhase(data: SyncData | null | undefined, now: number): SyncPhase {
  if (!data) return "none";
  const request = data.request;
  if (request && !completedAfterRequest(data)) {
    if (request.delivery === "failed") return "request-failed";
    return now - Date.parse(request.requestedAt) >= SYNC_TIMEOUT_MS ? "timeout" : "pending";
  }
  return data.status ?? "none";
}
