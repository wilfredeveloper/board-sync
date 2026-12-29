export const STATUSES = ["pending", "waiting-on-you", "in-progress", "done"] as const;
export const PRIORITIES = ["urgent", "high", "normal", "low"] as const;

export type Status = (typeof STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type Scope = "live" | "demo" | "preview";

export const STATUS_LABEL: Record<Status, string> = {
  pending: "Pending",
  "waiting-on-you": "Waiting on you",
  "in-progress": "In progress",
  done: "Done",
};

export interface Bot {
  key: string;
  name: string;
  id?: string;
}

export interface Link {
  label: string;
  url: string;
}

export interface HistoryEntry {
  at: string;
  by: string;
  note: string;
}

export interface Item {
  id: string;
  title: string;
  ownerBot: string;
  collaboratorBots: string[];
  status: Status;
  priority: Priority;
  deadline: string | null;
  summary: string;
  nextStep: string;
  links: Link[];
  createdAt: string;
  updatedAt: string;
  history: HistoryEntry[];
  position?: number;
  revision: number;
}

export interface Board {
  schemaVersion: 1;
  timezone: string;
  updatedAt: string;
  companionName: string | null;
  bots: Bot[];
  items: Item[];
}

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

export const NOTE_MAX = 500;
export const OWNER = "owner";
