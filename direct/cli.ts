import { Alerts, idOf, origin, uuid, key } from "./alerts";
import { ensure } from "./listener";
import { parseArgs } from "node:util";
import { join, isAbsolute } from "node:path";
import { lstat, readFile } from "node:fs/promises";
import {
  chrome,
  home,
  resolveTarget,
  type Target,
  type View,
  type Owner,
} from "./chrome";

const usage = `muse send 02 '你好'          Send the exact text once, or use - for stdin
muse read 02 [--last 3]     Read replies to the latest visible user message
muse check 02 --after 20m [--file /absolute/path]    Check once after a delay
muse watch 02 | events 02 | unwatch 02    Subscribe, inspect or stop notifications
Use --chat UUID for a known side conversation. A send automatically subscribes the originating agent.
Use 01–04 or a manager name. The host selects agy/codex. Outside an agent pass --owner agy or --owner codex.
Check waits in this process. Interrupt it to cancel. Messages never wait on a check.`;

export function ownerFor(
  explicit?: string,
  env: NodeJS.ProcessEnv = process.env,
): Owner {
  const c = !!env.CODEX_THREAD_ID,
    a = !!env.ANTIGRAVITY_CONVERSATION_ID;
  const detected = c === a ? undefined : a ? "agy" : "codex";
  const owner = explicit ?? detected;
  if (owner !== "codex" && owner !== "agy")
    throw Error("Specify --owner agy or --owner codex");
  if (detected && owner !== detected)
    throw Error("Use your own manager from the originating application");
  return owner;
}
export function duration(text: string) {
  const match = /^(\d+)(s|m|h)$/.exec(text);
  if (!match) throw Error("Use 30s, 20m or 1h");
  const ms = Number(match[1]) * { s: 1000, m: 60000, h: 3600000 }[match[2]]!;
  if (!Number.isSafeInteger(ms) || ms > 2147483647)
    throw Error("Delay out of range");
  return ms;
}

const pause = (ms: number) => Bun.sleep(ms);
export async function send(
  t: Target,
  text: string,
  browser = chrome,
  sleep = pause,
  clicked?: (cursor: string) => void,
) {
  if (!text.trim() || text.includes("\x00"))
    throw Error("Expected a nonempty message");
  const base = { url: t.url, count: 1 };
  const old = await browser(t, { ...base, op: "read" });
  const input = { ...base, text, cursor: old.cursor };
  const typed = await browser(t, { ...input, op: "type" }, old.tab);
  if (typed.status !== "typed") throw Error("Could not fill composer");
  for (let n = 0; n < 12; n++) {
    await sleep(180);
    let click: View;
    try {
      click = await browser(t, { ...input, op: "click" }, old.tab);
    } catch (e) {
      throw Error(
        "Check the original composer and conversation before another send. " +
          (e as Error).message,
      );
    }
    if (click.status === "no-button") continue;
    if (click.status !== "clicked")
      throw Error("Unknown click result. Check the original tab.");
    clicked?.(old.cursor ?? "");
    // Never issue another click after a click, a lost response or an ambiguous result.
    for (let i = 0; i < 8; i++) {
      await sleep(1000);
      let now: View;
      try {
        now = await browser(t, { ...base, op: "read", text }, old.tab);
      } catch {
        return { status: "clicked-unverified", tab: old.tab };
      }
      if (!now.userId || now.userId === old.userId || !now.matches) continue;
      if (["failed", "delivered", "unconfirmed", "reply"].includes(now.status))
        return now;
      if (i === 7)
        return {
          ...now,
          status: now.status === "waiting" ? "clicked-unverified" : now.status,
        };
    }
    return { status: "clicked-unverified", tab: old.tab };
  }
  throw Error("No enabled Send button. Check the unsent draft.");
}
export async function inspectFile(path: string) {
  if (!isAbsolute(path)) throw Error("Use an absolute result path");
  try {
    const st = await lstat(path);
    if (!st.isFile()) return { path, status: "not-regular" };
    if (!st.size) return { path, status: "empty" };
    const meta = { path, bytes: st.size, modified: st.mtime.toISOString() };
    if (!/\.json$/i.test(path) || st.size > 20 * 1024 * 1024)
      return { ...meta, status: "present" };
    try {
      JSON.parse(await readFile(path, "utf8"));
    } catch (e) {
      if (e instanceof SyntaxError) return { ...meta, status: "invalid-json" };
      throw e;
    }
    return { ...meta, status: "valid-json" };
  } catch (e) {
    return {
      path,
      status:
        (e as NodeJS.ErrnoException).code === "ENOENT"
          ? "missing"
          : "unreadable",
    };
  }
}

export async function check(
  t: Target,
  ms: number,
  file?: string,
  browser = chrome,
  sleep = pause,
) {
  if (file && !isAbsolute(file)) throw Error("Use an absolute result path");
  const read = () => browser(t, { op: "read", url: t.url, count: 10 });
  const start = ms ? await read().catch(() => undefined) : undefined;
  const due = Date.now() + ms;
  if (ms) await sleep(ms);
  const result = file ? await inspectFile(file) : undefined;
  try {
    const now = await read();
    const sameTurn =
      ms && start?.userId && now.userId
        ? start.userId === now.userId
        : undefined;
    return { due: new Date(due).toISOString(), ...now, sameTurn, file: result };
  } catch (e) {
    return {
      status: "page-unavailable",
      error: (e as Error).message,
      file: result,
    };
  }
}
export async function main(args: string[]) {
  if (!args.length || args.includes("--help")) {
    console.log(usage);
    return;
  }
  const {
    values,
    positionals: [cmd, lane, msg, ...extra],
  } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      chat: { type: "string" },
      owner: { type: "string" },
      last: { type: "string" },
      after: { type: "string" },
      file: { type: "string" },
    },
  });
  if (
    !lane ||
    extra.length ||
    !["send", "read", "check", "watch", "events", "unwatch"].includes(cmd) ||
    (cmd === "send") !== (msg !== undefined) ||
    (cmd !== "check" &&
      (values.after !== undefined || values.file !== undefined)) ||
    (values.last !== undefined && cmd !== "read")
  )
    throw Error(usage);
  const owner = ownerFor(values.owner);
  const targets: Target[] = await Bun.file(join(home, "managers.json")).json();
  const t = resolveTarget(targets, owner, lane);
  if (values.chat) {
    if (!uuid.test(values.chat) || targets.some((m) => idOf(m) === values.chat))
      throw Error("Use a distinct side chat ID");
    const db = new Alerts();
    const route = db.get(values.chat);
    if (
      (route && (route.owner !== owner || route.lane !== t.lane)) ||
      (!route && cmd !== "watch")
    )
      throw Error("Watch this side chat under its own manager first");
    db.db.close();
    t.url = "https://muse.ai/thread/" + values.chat;
  }
  if (["watch", "events", "unwatch"].includes(cmd)) {
    const thread = origin(owner);
    const db = new Alerts();
    const r = { owner, lane: t.lane, thread, chat: idOf(t) };
    if (cmd === "watch") {
      await ensure(db, "codex");
      if (owner === "agy") await ensure(db, owner);
      const v = await chrome(t, { op: "read", url: t.url, count: 1 }).catch(
        (e) => {
          if (!values.chat) throw e;
        },
      );
      db.watch(t, thread, v?.cursor ?? "");
    }
    if (cmd === "unwatch") db.unwatch(r);
    console.log(
      JSON.stringify(
        { owner, lane: t.lane, chat: r.chat, ...db.status(r) },
        null,
        2,
      ),
    );
    db.db.close();
    return;
  }
  const count = Number(values.last ?? 1);
  if (!Number.isInteger(count) || count < 1 || count > 100)
    throw Error("Use --last 1 to 100");
  let note: string | undefined, onClick: ((cursor: string) => void) | undefined;
  if (cmd === "send" && process.env[key(owner)]) {
    try {
      const thread = origin(owner);
      const db = new Alerts();
      await ensure(db, "codex");
      if (owner === "agy") await ensure(db, owner);
      onClick = (cursor) => {
        try {
          db.watch(t, thread, cursor, true);
          note = db.status({ thread, chat: idOf(t), owner, lane: t.lane })
            .attached
            ? "attached"
            : "awaiting-extension";
        } catch {
          note = "watch-unavailable";
        }
      };
    } catch {
      note = "listener-unavailable";
    }
  }
  const result =
    cmd === "send"
      ? await send(
          t,
          msg === "-" ? await Bun.stdin.text() : msg,
          chrome,
          pause,
          onClick,
        )
      : cmd === "read"
        ? await chrome(t, { op: "read", url: t.url, count })
        : await check(t, duration(values.after ?? "0s"), values.file);
  console.log(
    JSON.stringify(
      { owner, lane: t.lane, name: t.name, notifications: note, ...result },
      null,
      2,
    ),
  );
}
if (import.meta.main)
  main(Bun.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
