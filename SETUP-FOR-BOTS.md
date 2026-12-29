# Setup for bots

Follow these steps in order. Use the tagged release `v1.0.0`. Do not install from the latest commit on a branch.

The public repository is https://github.com/wilfredeveloper/board-sync.

Ask the person's permission before you install, clone, or change login settings. If they say no, stop.

Every command below is non-interactive. Read the exit code and the `--json` output. With `--json`, stdout is exactly one JSON document. Package and build output goes to stderr.

Exit codes:

| Code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | The command failed |
| 2 | The command was used wrongly |
| 3 | Node.js is present but outside `^20.19.0 \|\| >=22.12.0` |
| 4 | The port is already used by another program |
| 5 | Install has not been run yet |

If `node` is missing, the command cannot start, so it cannot return exit code 3. Stop and ask the person to install a supported Node.js.

## Limits

- The board does not open on a phone. It listens only on this computer.
- This computer must be on and online for a webhook to reach a bot.
- `enable` installs a login service. Starting automatically after a real login or restart has not been observed.
- On Windows, the app was tested on Windows Server 2022, not on Windows 10 or Windows 11.

## 1. Check Node.js and Git

```bash
node -v
git --version
```

The Node version must satisfy `^20.19.0 || >=22.12.0`. That means Node.js 20.19 or newer in the 20 line, or Node.js 22.12 or newer. Node.js 21 is not supported. If `node` or `git` is missing, or Node is outside that range, stop and ask the person to install what is missing from [https://nodejs.org](https://nodejs.org) and [https://git-scm.com](https://git-scm.com). Do not continue.

## 2. Clone the tagged release

Clone into a permanent folder that will stay on this computer. Do not clone into a temporary folder. Do not clone over an existing install. If `board-sync` already exists, stop and ask the person. Do not delete or replace that folder.

Linux and macOS:

```bash
git clone --branch v1.0.0 --depth 1 https://github.com/wilfredeveloper/board-sync board-sync
cd board-sync
```

Windows PowerShell:

```powershell
git clone --branch v1.0.0 --depth 1 https://github.com/wilfredeveloper/board-sync board-sync
cd board-sync
```

Check:

```bash
git describe --tags --exact-match
```

The result must be `v1.0.0`. If git reports that the tag does not exist, stop. Do not check out `main` or another branch instead.

## 3. Install

```bash
node bin/board-sync.mjs install --json
```

This command installs the packages first, then builds the board. Run it again if you are unsure. A second run is safe. If another command says dependencies are not installed, run install and try again.

Check that stdout is one JSON document and that it has `"ok": true`. The data folder in that JSON must be outside the clone.

## 4. Start at login

```bash
node bin/board-sync.mjs enable --json
```

This must not ask for a password or administrator rights.

- Linux writes a systemd user service named `board-sync.service`.
- macOS writes a LaunchAgent named `local.board-sync`.
- Windows writes the Startup file `Board Sync.cmd` in the current user's Startup folder.

`enable` saves the port. If the person set `BOARD_SYNC_PORT`, later commands, including `status`, use that saved port.

If a login service from a different copy, or an unrelated older install such as an existing `board-sync.service`, is already present, `enable` changes nothing and exits with an error. Repeating `enable` from this same clone is safe.

Check:

```bash
node bin/board-sync.mjs status --json
```

Success is exit code 0 and `"running": true`. `"loginService": true` means this copy's login file is in place.

If the port is busy, the command exits 4. Do not kill an unknown program. Ask the person, or set `BOARD_SYNC_PORT` to a free port and run `enable` again.

## 5. Save the webhook URL

Create the companion bot webhook routine if it does not exist. Then save only the URL:

```bash
node bin/board-sync.mjs set-webhook-url "https://example.invalid/hook" --json
```

Use the real routine URL in place of the example. If you cannot see the webhook URL, ask the person to copy the URL and the key from the routine in their Grok Bot app. You may save the URL with the command above. Do not pass the webhook key on the command line, and do not ask the person to paste the key into chat.

The person opens the board URL from `status` and pastes the key on the setup screen. If the URL was not saved, that screen also asks for the URL. The key goes only on the setup screen.

## 6. Set bots and time zone

Write a JSON file, then:

```bash
node bin/board-sync.mjs settings settings.json --json
```

Example `settings.json`:

```json
{
  "timezone": "UTC",
  "companionName": "Companion",
  "bots": [{ "key": "harbor", "name": "Harbor" }]
}
```

Use the person's own time zone and bot names. Do not copy names or a time zone from another board.

## 7. Twice-daily sync and the first sync

Create a twice-daily sync routine if it does not exist. Then run a first sync now. Do not wait for the first scheduled run.

A scheduled run is isolated. It cannot read other bots' chats. Hand the work to the main chat with WakeParent, and do the sync there.

Every sync ends with `sync-result`, including a sync started from the twice-daily routine, a first sync, and a sync that arrived by webhook.

## 8. Read and update the board

No API token is used. These commands read and write the local data folder.

```bash
node bin/board-sync.mjs board --json
```

Each card has a `revision`. To change an existing card, send that revision back as `ifRevision`:

```bash
node bin/board-sync.mjs upsert items.json --json
```

```json
{
  "items": [
    {
      "id": "book-ferry",
      "ifRevision": 1,
      "summary": "Two seats, morning sailing.",
      "history": [{ "at": "2026-12-29T11:00:00Z", "by": "harbor", "note": "Checked the timetable." }]
    }
  ]
}
```

If the command fails because the card changed, read the board again and retry with the new revision. Do not overwrite the newer card.

When a sync finishes, record the result:

```bash
node bin/board-sync.mjs sync-result result.json --json
```

```json
{ "status": "ok", "note": "Board updated.", "requestedAt": "2026-12-29T10:00:00.000Z" }
```

`requestedAt` must be the value from that sync request when the sync came from a webhook. `status` is `ok` or `failed`.

## Webhook payloads

Sync:

```json
{ "action": "sync", "requestedAt": "2026-12-29T10:00:00.000Z" }
```

Kickoff:

```json
{
  "action": "kickoff",
  "itemId": "book-ferry",
  "title": "Book the ferry",
  "ownerBot": "Harbor",
  "ownerBotKey": "harbor",
  "nextStep": "Confirm names.",
  "note": "Window seat"
}
```

If the board has the owning bot's id, the payload also includes `ownerBotId`. Existing fields stay. Kickoffs are routed to the owning bot. The companion bot that receives the webhook should pass the kickoff to that bot.

The board moves the card to In progress before it sends the webhook, so a bot that reacts quickly can read the moved card. If the webhook fails, the card is left unchanged unless a later write already changed it.

A `200` from the webhook means the request was accepted. It does not mean the sync finished.

## Update

```bash
node bin/board-sync.mjs update --json
```

This fetches tags and checks out the newest `v*` tag. It does not keep the data folder inside the clone, and it does not delete that folder. With `--json`, stdout is one JSON document.

## Uninstall

Keep the data:

```bash
node bin/board-sync.mjs uninstall --json
```

Delete the data only if the person asks:

```bash
node bin/board-sync.mjs uninstall --delete-data --json
```

## Demo

```bash
node bin/board-sync.mjs demo --json
```

Open [http://127.0.0.1:4174/?demo=1](http://127.0.0.1:4174/?demo=1). The demo is labelled, uses made-up tasks, and does not use the real data folder.

## Checks after setup

1. `node bin/board-sync.mjs status --json` exits 0 and reports `"running": true`.
2. The board URL from `status` opens on this computer.
3. Before the key is pasted, the page is the setup screen, not an empty board.
4. After the key is pasted, the key is not shown on the page.
5. `node bin/board-sync.mjs board --json` returns the board.
6. The data folder is outside the clone.
7. A first sync has been run and ended with `sync-result`.
