export function botHue(key: string): number {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

export function personName(key: string, bots: Map<string, { name: string }>): string {
  if (key === "owner") return "You";
  return bots.get(key)?.name ?? key;
}

export function safeHttpUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

export const PRIORITY_LABEL = { urgent: "Urgent", high: "High", normal: "Normal", low: "Low" } as const;
