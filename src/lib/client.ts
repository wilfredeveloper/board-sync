export function demoRequested(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("demo") === "1";
}

export function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const url = demoRequested() ? path + (path.includes("?") ? "&" : "?") + "demo=1" : path;
  return fetch(url, { ...init, headers, cache: "no-store" });
}
