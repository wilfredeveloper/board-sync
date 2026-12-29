import { useState } from "react";
import { apiFetch } from "@/lib/client";

export function SetupScreen({ urlConfigured, onConnected }: { urlConfigured: boolean; onConnected: () => void }) {
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch("/api/setup", {
        method: "POST",
        body: JSON.stringify({ ...(urlConfigured ? {} : { webhookUrl: url.trim() }), webhookKey: key }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Could not save the webhook.");
      setKey("");
      onConnected();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the webhook.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-5 py-10">
      <p className="text-sm font-medium text-amber-800">Board Sync</p>
      <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight">Connect your companion bot</h1>
      <p className="mt-4 text-base leading-relaxed text-stone-700">
        This board stays on this computer until your companion bot is connected. Paste the webhook key from the bot&apos;s routine. The key is saved on this computer and is not shown again.
      </p>
      <ol className="mt-6 list-decimal space-y-3 pl-5 text-sm leading-relaxed text-stone-700">
        <li>Ask the companion bot to install Board Sync and to create a webhook routine.</li>
        <li>{urlConfigured ? "The webhook URL is already saved." : "The bot can save the webhook URL. If it has not, paste the URL here too."}</li>
        <li>Paste the webhook key below. Do not paste the key into chat.</li>
      </ol>
      {!urlConfigured && (
        <label className="mt-6 block text-sm font-medium">
          Webhook URL
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="mt-1.5 h-10 w-full rounded-lg border border-stone-300 px-3 font-normal"
            autoComplete="off"
          />
        </label>
      )}
      <label className="mt-6 block text-sm font-medium">
        Webhook key
        <input
          type="password"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          className="mt-1.5 h-10 w-full rounded-lg border border-stone-300 px-3 font-normal"
          autoComplete="off"
        />
      </label>
      {error && <p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}
      <button
        type="button"
        onClick={() => void save()}
        disabled={saving}
        className="mt-5 inline-flex h-11 items-center justify-center rounded-lg bg-stone-900 px-4 text-sm font-semibold text-white disabled:opacity-60"
      >
        {saving ? "Saving…" : "Save and open the board"}
      </button>
      <a href="/?demo=1" className="mt-4 inline-block text-sm font-medium underline underline-offset-4">
        Try the demo
      </a>
      <p className="mt-2 text-xs text-stone-500">The demo uses made-up bots and tasks. It does not touch your real board.</p>
    </main>
  );
}
