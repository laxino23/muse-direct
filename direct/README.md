# Install Muse Direct and Muse Replies

Use the [daily workflow](../README.md) from the original Codex or AGY conversation. For an existing installation, update the local receiver and the existing unpacked extension directories together. Reload each existing card once and check for version 4.1.0 in `muse events`. Keep the original manager tabs open. The receiver accepts 4.0.0 reply events during the transition, but only 4.1.0 cards distinguish explicit failure from uncertain delivery. Run `watch` again in the original AGY conversation to refresh its session helper before using delivery alerts.

## New Mac

1. Install Bun and Chrome. For notifications use the Codex desktop CLI with `queue` support or AGY with its local `agentapi`. Chrome needs JavaScript from Apple Events enabled. Only grant automation access to the intended application.
2. Give each dedicated Chrome window its [exact name](../README.md). Open the two existing manager conversations for that account. Record the full Muse links in a private copy of [the configuration template](managers.example.json). Every URL must have a different conversation UUID. Keep the file outside Git.
3. From the checkout run the following commands. Replace the eight placeholder URLs before running setup.

```sh
bun install --frozen-lockfile
cp -n direct/managers.example.json "$HOME/muse-managers.local.json"
```

```sh
bun run setup "$HOME/muse-managers.local.json"
~/.local/bin/muse --help
```

4. In each dedicated Chrome profile use **Load unpacked** on its own folder under `~/.local/share/muse-direct/extensions/Muse-01` through `Muse-04`. Each profile needs only one copy. The extension observes Muse pages and reports metadata to the local listener on 127.0.0.1 port 19374.
5. From the receiving agent conversation run `~/.local/bin/muse watch 01 --owner codex` with the correct account and owner. Check `~/.local/bin/muse events 01 --owner codex` for `watching`, `attached` and the extension version. Use `--owner agy` inside AGY. This check sends no message.

## Recovery

- After a restart use `watch` in the intended thread to start the listener and subscribe. If the page stays detached, check the exact URL, the profile and the extension. The extension icon attaches to already loaded pages without opening a tab.
- If an alert is missing, inspect `events` and `read` before taking any other action. A hidden tab can defer delivery. If a message is still sending or unconfirmed, leave it alone. The `delivery` field describes the latest user row independently of reply generation. Status badges may be absent. In that case a new reply can arrive without a delivery notice.
- A Codex queue warning can coexist with successful delivery after the current turn ends. AGY checks the recipient ID. Only a new turn in the intended thread verifies wake-up.
- The newest subscription determines who receives future changes. Stopping it leaves chat history and remote work untouched. No notification is sent for replies predating the watch.
- Re-running `bun run setup` uses the installed manager file and retains profile keys. It writes the CLI and the four local card folders. Existing cards installed from a different folder keep using their original paths. Do not load a second copy. Do not restart an old relay to restore notifications.

Keep the contents of `~/.local/share/muse-direct` private. The local event store records chat IDs, message IDs, times and delivery outcomes. Alerts contain a fixed instruction to read the original conversation. The extension never submits messages.
