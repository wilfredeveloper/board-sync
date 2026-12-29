# Board Sync

Board Sync is a small board that runs on your own computer. It shows what your bots have pending, in one place. A companion bot keeps the cards up to date.

The board listens only on this computer, at `127.0.0.1`. It does not publish a website, and it does not create an account.

## What it can access

- The board files in a local data folder on this computer.
- The webhook URL and key you save for your companion bot. The key stays on this computer. It is not shown again, and it is not sent back to the browser.
- The companion bot, when you press **Sync now** or **Kick off now**. The board sends the request to the webhook URL you saved.

It does not read your other files, your email, or other websites. Other websites open in your browser cannot change the board.

## What you can do

- See cards in Pending, Waiting on you, In progress, and Done.
- Open a card for the owning bot, priority, deadline, summary, next step, links, and history.
- Drag a card to another column, or drag to reorder.
- Press **Sync now**. The board shows whether a sync was requested, finished, failed, or still has no result after about 15 minutes. A bot accepting the request is not the same as the sync finishing.
- Press **Kick off now**, with an optional note. The board moves the card to In progress, then tells the owning bot. If the companion bot cannot be reached, the card goes back to how it was, unless it was changed again in the meantime.
- Press **Mark done** or **Reopen**.

## Requirements and limits

- Windows, macOS or Linux, with Git and Node.js. Use Node.js 20.19 or newer in the 20 series, or Node.js 22.12 or newer. The long-term support version from [nodejs.org](https://nodejs.org) is the simplest choice.
- The board opens only on the computer where it is installed. It does not open on a phone.
- The computer must be on and online for syncing and for sending work to your bots.
- The board works with a companion bot in Grok Bot, which syncs the cards and passes work to the bot that owns them. The demo works without one.
- Enabling start at login sets the board to start when you log in, but starting automatically after a real login or restart has not been observed. If the board does not open after a restart, run the start command in the Board Sync folder, as shown below.
- On Windows, the app was tested on Windows Server 2022. It has not been tested on Windows 10 or Windows 11.

## Setup through the bot

The easiest way to set up Board Sync is through its companion bot in Grok Bot.

The bot must ask your permission before it installs anything.

1. Install the long-term support version of [Node.js](https://nodejs.org) and [Git](https://git-scm.com), if they are not already installed.
2. Ask the companion bot to install Board Sync from this repository into a permanent folder and to start it when you log in.
3. Ask the bot to create a webhook routine for sync and kickoff, and a twice-daily sync routine.
4. Open the board on the same computer. The first screen asks for the webhook key, which you can copy from the bot's webhook routine in Grok Bot. Paste the key on that screen only, never in chat. If the screen also asks for the webhook URL, copy that from the same routine.
5. The bot can then set your bots and time zone, run a first sync, and keep the cards up to date.

The bot follows [SETUP-FOR-BOTS.md](SETUP-FOR-BOTS.md).

## Manual setup

Install Node.js and Git as described above, then run these commands in your home folder or another permanent folder. Do not clone over an existing installation.

```bash
git clone --branch v1.0.0 --depth 1 https://github.com/wilfredeveloper/board-sync board-sync
cd board-sync
node bin/board-sync.mjs install
node bin/board-sync.mjs enable
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). If you set `BOARD_SYNC_PORT`, `enable` saves that port and later commands use it.

`enable` sets the board to start when you log in:

- Linux: a systemd user service
- macOS: a LaunchAgent
- Windows: a Startup file in your Startup folder, without administrator rights

If a login service from a different copy is already installed, `enable` leaves it alone and stops with an error.

If you only want the board running now:

```bash
node bin/board-sync.mjs start
```

Check it with:

```bash
node bin/board-sync.mjs status
```

## Demo

```bash
node bin/board-sync.mjs demo
```

Open [http://127.0.0.1:4174/?demo=1](http://127.0.0.1:4174/?demo=1). The demo uses made-up bots and tasks. A banner says so. It does not use your real board or your webhook key.

You can also open the demo from the setup screen with **Try the demo**.

## Where data lives

Updates replace the program files. They do not replace this folder:

- Linux: `~/.local/share/board-sync`
- macOS: `~/Library/Application Support/BoardSync`
- Windows: `%LOCALAPPDATA%\BoardSync`

The folder is outside the git clone, and git ignores local board files, so a board is not committed by accident.

## Update

```bash
node bin/board-sync.mjs update
```

This switches the clone to the newest `v*` tag, reinstalls, and rebuilds. It does not follow the latest commit on a branch.

## Uninstall

```bash
node bin/board-sync.mjs uninstall
```

This stops the board and removes the login service that belongs to this copy. Your data folder is kept.

To delete the data as well:

```bash
node bin/board-sync.mjs uninstall --delete-data
```

## Troubleshooting

- **`node` is not found.** Install Node.js from [nodejs.org](https://nodejs.org), open a new terminal, and run the command again.
- **Node is too old or unsupported.** Install a version listed under [Requirements and limits](#requirements-and-limits).
- **Port 4173 is already in use.** Close the other program, or set `BOARD_SYNC_PORT` to a free port and run `enable` again. The saved port is used after that.
- **`enable` says a login service belongs to a different copy.** Nothing was changed. Use the original folder, or remove that other login service yourself if you mean to replace it.
- **The setup screen asks for a key.** Paste the webhook key from the routine in your Grok Bot app. If the URL is not saved yet, paste that too. The key goes only on the setup screen.
- **Sync stays on “Sync requested”.** The bot accepted the request, but it has not recorded that the sync finished. Wait, or press **Retry sync** after about 15 minutes.
- **Kick off fails.** The card is left unchanged. Check that the webhook URL and key are saved, then try again.
- **The board does not start at login on Linux.** Run `systemctl --user status board-sync.service`. A login session with a systemd user service is required.

## Licence

MIT. See [LICENSE](LICENSE).

Made by BBG Studio, [Built by the Great Studio](https://builtbythegreat.com).
