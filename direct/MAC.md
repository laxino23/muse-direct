# One Mac with four Muse logins

Use five macOS accounts. Each of the four standard users runs the Muse desktop app. Return to the main macOS account to work with Chrome, Codex and AGY. All four dedicated Chrome profiles live under that main macOS account. Leave the personal Chrome profile alone.

| macOS user running Muse.app | Muse account in the app and web | Exact Chrome window name on the main desktop | Extension folder |
| --- | --- | --- | --- |
| `muse1` | 大壮 | `Muse 01 · 大壮` | `Muse-01` |
| `muse2` | 张三丰 | `Muse 02 · 张三丰` | `Muse-02` |
| `muse3` | 王翠花 | `Muse 03 · 王翠花` | `Muse-03` |
| `muse4` | 比尔 | `Muse 04 · 比尔` | `Muse-04` |

For example, to contact 大壮 from Codex, stay on the main desktop. Muse Direct finds the window named `Muse 01 · 大壮` and its registered Codex conversation. AGY uses a separate conversation in the same window. Muse Replies reports changes to a local receiver. The receiver sends a notice back to the issuing agent thread. The agent reads the original reply and checks any deliverables.

## 1. Sign in to the desktop app

1. Install Muse in `/Applications`. As an administrator, open **System Settings → Users & Groups → Add User** and [create the four standard users](https://support.apple.com/zh-cn/guide/mac-help/mchl3e281fc9/27/mac/27) if missing.
2. Enable [Fast User Switching](https://support.apple.com/zh-cn/guide/mac-help/mchlp2439/27/mac/27) under **System Settings → Menu Bar → Add Controls**. Add it to the menu bar or Control Center.
3. Switch to each user, open Muse.app and sign in to the account in the table. Check the displayed identity and device connection. Leave the app running and **switch users without logging out**. Return to the main account.
4. After a reboot, sign in to the four macOS sessions again and check Muse in each. This read-only command on the main desktop should show one main process per user.

```sh
ps -axo user,comm | grep '/Muse.app/Contents/MacOS/Muse$'
```

A running process alone cannot confirm the signed-in identity or the connection. For file tasks, choose a project folder with the required access for the assigned macOS user. Check the input and output permissions separately. A path in the main user's home may be inaccessible from another account.

## 2. Prepare Chrome on the main desktop

1. Use Chrome's profile menu to [add or reuse four dedicated profiles](https://support.google.com/chrome/answer/2364824?hl=zh-Hans). Sign in to Muse on the web in each profile with the same Muse account as its desktop counterpart. Four windows in a single profile share a web login.
2. In each dedicated window, use **More → More tools → [Name window](https://support.google.com/chrome/answer/2391819?hl=zh-Hans)**. Copy the exact name from the table, including spaces and the middle dot. The CLI matches the window name independently of the profile name.
3. Keep two ordinary tabs loaded per window, one for the original Codex manager and one for the original AGY manager. Each registered address must occur exactly once in its window. For a fresh deployment, designate two separate conversations per account and record all eight unique links privately. For an existing deployment, reuse the links in `~/.local/share/muse-direct/managers.json`. Check the owner and account before opening a missing link. Preserve existing tabs and drafts.
4. For the CLI to interact with Chrome, enable **View → Developer → [Allow JavaScript from Apple Events](https://chromium.googlesource.com/experimental/website/+/HEAD/site/developers/applescript.md)**. This setting allows browser scripting. Grant macOS Automation access to Chrome only for the intended callers.

## 3. Install Muse Direct and Muse Replies on the main desktop

For a fresh checkout, install Bun and follow the [installer instructions](README.md#new-mac). Run these commands from the repository root in the main account.

```sh
bun install --frozen-lockfile
umask 077
cp -n direct/managers.example.json "$HOME/muse-managers.local.json"
nvim "$HOME/muse-managers.local.json"
```

Replace all eight placeholder URLs with the matching `https://muse.ai/thread/<uuid>` links. Preserve the lane, name and owner fields. Save the file before continuing.

```sh
bun run setup "$HOME/muse-managers.local.json"
~/.local/bin/muse --help
```

In each dedicated profile, open `chrome://extensions`, enable **Developer mode** and choose [Load unpacked](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked). Select only the matching folder under `~/.local/share/muse-direct/extensions/`. Press **Command + Shift + G** in the file picker to enter the path. Check the account number and name on the card. One copy covers both manager tabs.

For an existing installation, check the original extension's source folder before updating. Running `bun run setup` without arguments reuses the installed bindings and keys. It writes the default folders, while Chrome keeps loading its original folder. If those paths differ, verify the existing folder has the matching build before reloading the existing card. Avoid installing a second copy. The toolbar icon can reconnect loaded pages. Keep local bindings, extension folders, keys and notification history private.

## 4. Configure the two receiving agents

Setup installs the local CLI and extension files. Configure each agent's instructions separately on the main account.

| | Codex | AGY |
| --- | --- | --- |
| Instructions | [Codex skill](../skill/muse-codex/SKILL.md) at `~/.codex/skills/muse-codex/SKILL.md` | Use [AGY instructions](AGY.md) in the active workflow, here `~/.agents/skills/muse-local-workflow/SKILL.md` |
| Notification support | Desktop Codex CLI with `queue --thread … --message … --resume` | Executable `~/.gemini/antigravity/bin/agentapi` with `send-message` |
| Host-provided identity | `CODEX_THREAD_ID` | `ANTIGRAVITY_CONVERSATION_ID` |
| Manager selection | `--owner codex` | `--owner agy` |

Preserve existing local rules when merging instructions. Never copy one agent's session ID into the other. Run each block **inside its own intended receiving conversation**. A standalone terminal cannot supply that conversation's identity. Start with 01 and repeat for 02–04 as needed.

**Codex**

```sh
~/.local/bin/muse read 01 --owner codex --last 1
~/.local/bin/muse events 01 --owner codex
```

**AGY**

```sh
~/.local/bin/muse read 01 --owner agy --last 1
~/.local/bin/muse events 01 --owner agy
```

For initial registration or deliberate recovery, have the receiving thread run `~/.local/bin/muse watch 01 --owner codex` or its AGY equivalent `~/.local/bin/muse watch 01 --owner agy`, then repeat its own `events` check. This starts the local receiver as needed and selects that thread for future notices. It sends no chat message. The latest watch replaces the previous recipient for that manager and skips history. An authorized `send` also registers the sender. Check its notification status.

## 5. Check the connection after a restart

| Observation | What to check next |
| --- | --- |
| A Muse process is missing | Switch to that macOS user and check the desktop app and login. |
| `Dedicated window missing or ambiguous` | Check the exact Chrome window name and duplicate windows. |
| `Expected one open manager tab` | Compare the URL with the registered owner and lane. Reopen the original link if missing. A different chat with the same title will fail. |
| `attached=false` | Check the loaded page, matching profile, extension and local listener on `127.0.0.1:19374`. A stored version may be stale. |
| `watching=false` | This thread is not subscribed. Check who should receive alerts before using `watch`. |
| `attached=true`, `watching=true`, `page.version=4.1.0` | The page recently reported and this thread is subscribed. To verify wake-up, confirm a new reply actually starts a turn in the intended agent conversation. |

The extension observes message metadata. Muse Direct handles reading and sending through Chrome. A delivery badge confirms transport only. A queue receipt alone cannot prove wake-up. For an authorized live test, send once from one owner, wait for a new turn, then read back the matching reply. Verify the other owner independently. Follow the [daily workflow](../README.md#daily-workflow) for uncertain sends, follow-up and acceptance.
