import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { home, type Owner, type Target } from "./chrome";
import { Alerts, deliver, idOf, origin, uuid, validRows } from "./alerts";
export const endpoint = "http://127.0.0.1:19374";
export type Profiles = Record<string, string>;
export function receive(db: Alerts, targets: Target[], profiles: Profiles) {
  return async (req: Request) => {
    const deny = () => new Response(null, { status: 403 });
    if (
      req.url !== endpoint + "/observe" ||
      req.method !== "POST" ||
      !/^chrome-extension:\/\/[a-p]{32}$/.test(req.headers.get("origin") || "")
    )
      return deny();
    const lane = Object.keys(profiles).find(
      (l) => req.headers.get("authorization") === "Bearer " + profiles[l],
    );
    if (!lane) return deny();
    try {
      const { chat, tab, rows, version, attached } = await req.json();
      if (
        typeof chat !== "string" ||
        !uuid.test(chat) ||
        !validRows(rows) ||
        !Number.isSafeInteger(tab) ||
        (version !== "4.0.0" && version !== "4.1.0") ||
        (version === "4.0.0" &&
          rows.some((x) => x.kind === "failed" || x.kind === "delivered")) ||
        typeof attached !== "boolean"
      )
        return deny();
      const manager = targets.find((t) => idOf(t) === chat);
      const route = db.get(chat);
      const watch = manager ? manager.lane === lane : route?.lane === lane;
      if (watch) {
        if (
          route &&
          route.lane === lane &&
          (!manager || route.owner === manager.owner)
        )
          db.observe(chat, lane, rows, tab, version);
        else if (attached)
          db.db
            .query("INSERT OR REPLACE INTO pages VALUES(?,?,?,?,?)")
            .run(chat, Date.now(), tab, version, rows.at(-1)?.id || "");
      }
      return Response.json({ ok: true, watch: !!watch });
    } catch {
      return deny();
    }
  };
}

export async function start(owner: Owner) {
  const thread = owner === "agy" ? origin(owner) : "";
  const db = new Alerts();
  const targets: Target[] = await Bun.file(join(home, "managers.json")).json();
  const profiles: Profiles = await Bun.file(join(home, "profiles.json")).json();
  if (owner === "codex") {
    Bun.serve({
      hostname: "127.0.0.1",
      port: 19374,
      maxRequestBodySize: 16000,
      fetch: receive(db, targets, profiles),
    });
  }
  // AGY credentials are inherited only by its own session helper. They
  // never reach the receiver, SQLite, or Chrome.
  const instance = process.argv[3];
  const k = owner === "codex" ? "receiver" : thread;
  const pulse = db.db.query(
    "UPDATE helpers SET seen=? WHERE name=? AND instance=?",
  );
  let last = 0;
  let lastUsed = Date.now();
  for (;;) {
    if (Date.now() - last > 1500) {
      if (!pulse.run(Date.now(), k, instance).changes) break;
      last = Date.now();
      if (owner === "agy") {
        if (
          db.db
            .query(
              "SELECT 1 FROM routes WHERE owner='agy' AND thread=? LIMIT 1",
            )
            .get(thread)
        )
          lastUsed = last;
        else if (last - lastUsed > 60000) {
          db.db
            .query("DELETE FROM helpers WHERE name=? AND instance=?")
            .run(k, instance);
          break;
        }
      }
    }
    await deliver(db, owner, targets, owner === "agy" ? thread : undefined);
    await Bun.sleep(450);
  }
}
export async function ensure(db: Alerts, owner: Owner) {
  const thread = owner === "agy" ? origin(owner) : "";
  const name = owner === "codex" ? "receiver" : thread;
  const get = () =>
    db.db.query("SELECT seen,instance FROM helpers WHERE name=?").get(name) as {
      instance: string;
      seen: number;
    } | null;
  const instance = "4.1.0:" + randomUUID();
  const spawn = db.db
    .transaction(() => {
      const h = get();
      // AGY credentials stay with the issuing session. On its next watch or
      // send, replace a legacy helper using the normal heartbeat handoff.
      if (
        h &&
        Math.abs(h.seen) > Date.now() - 30000 &&
        (owner === "codex" || h.instance.startsWith("4.1.0:"))
      )
        return false;
      db.db
        .query("INSERT OR REPLACE INTO helpers VALUES(?,?,?)")
        .run(name, instance, -Date.now());
      return true;
    })
    .immediate();
  if (spawn) {
    const env: Record<string, string | undefined> = {
      HOME: process.env.HOME,
      PATH: process.env.PATH,
      TMPDIR: process.env.TMPDIR,
      USER: process.env.USER,
      LANG: process.env.LANG,
    };
    if (owner === "agy") {
      for (const k of Object.keys(process.env))
        if (k.startsWith("ANTIGRAVITY_")) env[k] = process.env[k];
    }
    const p = Bun.spawn(
      [process.execPath, join(home, "listener.ts"), owner, instance],
      {
        stdin: "ignore",
        stdout: "ignore",
        stderr: "ignore",
        detached: true,
        cwd: home,
        env,
      },
    );
    p.unref();
  }
  for (let i = 0; i < 30; i++) {
    if ((get()?.seen || 0) > Date.now() - 30000) return;
    await Bun.sleep(50);
  }
  throw Error("Local listener unavailable");
}
if (import.meta.main) {
  const owner = process.argv[2];
  if (owner !== "codex" && owner !== "agy") throw Error("Unknown owner");
  await start(owner);
}
