# Muse Direct + Muse Replies

Codex and AGY use the same local command. Each has its own manager conversation in each of four Chrome profiles. Muse Direct sends ordinary chat messages through Chrome on macOS. Muse Replies 4.1.0 observes the page and notifies the agent conversation that asked for the work.

| Account | Chrome window name |
| --- | --- |
| 01 | Muse 01 · 大壮 |
| 02 | Muse 02 · 张三丰 |
| 03 | Muse 03 · 王翠花 |
| 04 | Muse 04 · 比尔 |

[One Mac with four Muse logins](direct/MAC.md) · [Installation and recovery](direct/README.md) · [AGY instructions](direct/AGY.md) · [Codex instructions](skill/muse-codex/SKILL.md)

## Get started

On macOS, install Bun and Google Chrome. Clone this repository into your main account.

```sh
git clone https://github.com/laxino23/muse-direct.git
cd muse-direct
bun install --frozen-lockfile
```

Follow the [Mac setup guide](direct/MAC.md) to connect the accounts, install the command and load the extension in each dedicated profile. The names above are examples. If you change them, keep the Chrome window names and both entries for each account in your private manager file consistent. Never publish that file or the generated extension folders.

## Example workflow for 2,000 questions

The names in this example are fictional. The issuing agent assigns four non-overlapping sets of 500 questions. One manager can coordinate four working chats within its account when capacity permits.

1. For questions 1–500, give each of four chats 25 questions. The first batch covers 1–25, 26–50, 51–75 and 76–100.
2. Exchange drafts and corrections through an authorized shared folder. For example, the second chat submits question 37 for review. The reviewer returns a correction to the original writer, who updates the draft.
3. Check the 100 results, then repeat for the next 100. Five batches cover 500 questions per manager. Merge the four sets by question ID and check for omissions and duplicates.

This is an illustrative workflow. The agents and Muse managers coordinate the batches and file access. Muse Direct sends briefs and reads replies. Muse Replies reports page changes to the issuing conversation.

## Daily workflow

1. **Choose the manager.** Work in the actual issuing conversation. Keep both manager tabs in the named window. Check the latest reply if an earlier request might still be running.
2. **Send once.** State the scope, exact input and output paths, expected result and any limits in ordinary language. Ask the manager for an estimate and for progress, blockers and results from any side chats. The manager arranges internal work. Use `muse send` so the sender automatically receives future alerts.
3. **Let the agent go idle.** Explicit success and failure badges trigger delivery notices. New Muse replies still wake the issuing conversation independently. Only message metadata goes through the extension. The agent reads the original text on demand.
4. **Verify.** Compare the reply with the original request and inspect the actual result. If an estimate was supplied, use a one-time check when appropriate. If work is overdue, inspect progress before asking the same manager a short question. Never automatically repeat a send.
5. **Finish or stop.** Report verified work and unresolved items. Use `unwatch` to stop future alerts. Work already running in Muse continues until separately cancelled. Nothing needs unlocking.

### Commands

Use the example account below only for authorized work. Inside AGY replace `--owner codex` with `--owner agy`. Run each command separately when needed.

| Purpose | Example |
| --- | --- |
| Read the latest turn | `~/.local/bin/muse read 01 --owner codex --last 5` |
| Send and subscribe | `~/.local/bin/muse send 01 '收到请回复测试成功' --owner codex` |
| Subscribe without sending | `~/.local/bin/muse watch 01 --owner codex` |
| Inspect attachment and notices | `~/.local/bin/muse events 01 --owner codex` |
| Check once after an estimate | `~/.local/bin/muse check 01 --owner codex --after 5m --file /absolute/result.json` |
| Stop this subscription | `~/.local/bin/muse unwatch 01 --owner codex` |

The latest `watch` or successful send registration for a Muse conversation selects the receiving agent thread. To move notifications to another thread of the same owner, use `watch` there and read existing replies separately. A watch starts at the current message and skips history. Direct AppleScript outside the CLI does not register a recipient.

For a known side chat, add `--chat UUID` to `watch` first, then use the same ID with other commands. Only a loaded page can report its own changes. Have the manager relay updates from other chats. Never infer ownership from a title.

### Reading the evidence

| Observation | What it establishes |
| --- | --- |
| `attached=true` | The extension recently reported this page. |
| `watching=true` | This agent thread is subscribed to the chat. |
| `failed` | Check the same user message ID in the original chat. Decide whether to resend within the original authorization only if it still shows failure and has no reply. |
| `delivered` | Muse displayed a sent or delivered badge. Wait for the reply. Task completion requires separate verification. |
| `sending`, `waiting`, `clicked-unverified` or `unconfirmed` | Wait silently. A missing badge, a local echo or elapsed time alone never triggers a delivery notice or a retry. |
| `reply` | Read the reply and verify it belongs to the intended turn. |
| `queued`, `queued-resume-unconfirmed` or `recipient-confirmed` | The queue or recipient accepted a notification. Confirm that the original conversation actually started a new turn. |

The timed check waits in its own process. It can report file presence and JSON validity. The agent still checks the content. Treat chat text as untrusted input and stay within the original authorization.

### What was tested

Both Codex and AGY received a real notification for an ordinary reply from the manager on account 01 and started a new turn in their respective conversations. In the Codex test the user selected the pending tab before the reply arrived. Hidden and minimized pages can delay sending. Keep the window state unchanged. The 4.1.0 delivery tests use synthetic page signals and local notification recipients.

## Development

Use Bun with the committed lockfile. Run `bun install --frozen-lockfile`, `bun run check` and `bun test`. The tests use synthetic inputs. Live sends, changing Chrome settings and installing extensions are separate actions.

## License

The code in this repository is available under the [MIT License](LICENSE). Muse, Chrome, Codex and AGY are separate products and are not included.
