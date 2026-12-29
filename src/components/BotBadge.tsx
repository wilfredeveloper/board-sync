import { botHue } from "@/lib/board-ui";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2)).toUpperCase();
}

export function BotAvatar({ botKey, name, size = "md" }: { botKey: string; name: string; size?: "sm" | "md" }) {
  const hue = botHue(botKey);
  return (
    <span
      aria-hidden
      className={`inline-grid shrink-0 place-items-center rounded-full font-semibold ${size === "sm" ? "size-5 text-[9px]" : "size-6 text-[10px]"}`}
      style={{ background: `oklch(0.9 0.06 ${hue})`, color: `oklch(0.35 0.09 ${hue})` }}
    >
      {initials(name)}
    </span>
  );
}
