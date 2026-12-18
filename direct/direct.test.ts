import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import {
  Alerts,
  deliver,
  idOf,
  wake,
  validRows,
  type Row,
  type Alert,
} from "./alerts";
import { send, ownerFor, duration } from "./cli";
import { receive, endpoint } from "./listener";
import { build } from "./package";
import { script, type Target } from "./chrome";
import { deliveryState } from "./page";
const t: Target = {
  owner: "codex",
  lane: "01",
  name: "Test",
  url: "https://muse.ai/thread/" + randomUUID(),
};
const other: Target = {
  ...t,
  owner: "agy",
  url: "https://muse.ai/thread/" + randomUUID(),
};
const targets = [t, other],
  thread = randomUUID(),
  chat = idOf(t),
  r = { chat, lane: t.lane, owner: t.owner, thread };
const row = (id: string, kind: Row["kind"] = "reply") => ({
  id,
  kind,
  size: 3,
});
const post = (
  rows: Row[],
  url = chat,
  auth = "secret",
  origin = "chrome-extension://" + "a".repeat(32),
  version = "4.1.0",
) =>
  new Request(endpoint + "/observe", {
    method: "POST",
    headers: { authorization: "Bearer " + auth, origin },
    body: JSON.stringify({
      chat: url,
      tab: 3,
      attached: true,
      version,
      rows,
    }),
  });
const event: Alert = {
  ...r,
  mid: "reply-1",
  id: 1,
  at: Date.now(),
  kind: "reply",
  outcome: "pending",
};
const ready = () => new Alerts(":memory:");
test("one click, ambiguous delivery does not retry, next send stays independent", async () => {
  let clicks = 0,
    saved = "";
  const browser = async (_: Target, req: any) => {
    if (req.op === "click") clicks++;
    return {
      tab: "7",
      selected: false,
      minimized: false,
      cursor: "old",
      status:
        req.op === "type"
          ? "typed"
          : req.op === "click"
            ? "clicked"
            : "waiting",
    };
  };
  for (let i = 0; i < 2; i++) {
    const result = await send(
      t,
      "hello",
      browser,
      async () => {},
      (s) => (saved = s),
    );
    expect(result.status).toBe("clicked-unverified");
  }
  expect(clicks).toBe(2);
  expect(saved).toBe("old");
  expect(duration("2m")).toBe(120000);
  expect(() => ownerFor("agy", { CODEX_THREAD_ID: thread })).toThrow();
});
test("content script sends no page text or drafts, works on hidden pages", async () => {
  const src = build(t, "test")["observer.js"];
  const messages: any[] = [],
    tasks: any[] = [];
  const row = {
    dataset: { messageRole: "assistant", messageId: "real-id" },
    innerText: "private reply",
  };
  const ctx: any = {
    document: {
      hidden: true,
      documentElement: {},
      querySelectorAll: () => [row],
    },
    location: { href: t.url },
    MutationObserver: class {
      observe() {}
    },
    setTimeout: (f: any) => {
      tasks.push(f);
      return 1;
    },
    setInterval: () => 2,
    addEventListener() {},
    chrome: {
      runtime: {
        id: "a",
        sendMessage: async (m: any) => {
          messages.push(m);
          return { ok: true, watch: true };
        },
      },
    },
  };
  ctx.window = ctx.top = ctx;
  runInNewContext(src, ctx);
  await Bun.sleep(5);
  tasks.shift()();
  await Bun.sleep(5);
  expect(messages[1].rows[0].id).toBe("real-id");
  expect(JSON.stringify(messages)).not.toContain("private");
});
test("receiver requires profile, origin, subscribed owner and valid fields", async () => {
  const db = ready(),
    handle = receive(db, targets, { "01": "secret", "02": "other" });
  expect((await handle(post([], chat, "bad"))).status).toBe(403);
  expect(
    (await handle(post([], chat, "secret", "https://muse.ai"))).status,
  ).toBe(403);
  expect((await (await handle(post([], chat, "other"))).json()).watch).toBe(
    false,
  );
  expect((await (await handle(post([], randomUUID()))).json()).watch).toBe(
    false,
  );
  expect(validRows([row("bad\nmessage")])).toBe(false);
  await handle(post([row("old")]));
  expect(db.status(r).attached).toBe(true);
  expect(db.events(r)).toEqual([]);
});
test("first attachment skips history, duplicate and streaming mutations collapse, new replies wake", async () => {
  const db = ready(),
    handle = receive(db, targets, { "01": "secret" });
  db.watch(t, thread, "");
  await handle(post([row("old")]));
  expect(db.events(r)).toHaveLength(0);
  for (const id of ["a", "a", "b"])
    await handle(post([row("old"), row("a"), { ...row(id), size: 10 }]));
  expect(db.events(r)).toHaveLength(2);
  expect(db.claim("agy")).toHaveLength(0);
  expect(db.claim("codex", undefined, Date.now() + 2000)).toHaveLength(2);
  expect(db.claim("codex", undefined, Date.now() + 3000)).toHaveLength(0);
});
test("direct send to unselected manager handles temporary browser ids and same-id warning", async () => {
  const db = ready();
  db.watch(t, thread, "old", true);
  const push = (...rows: Row[]) => db.observe(chat, "01", rows, 3, "4.0.0");
  push(row("old"));
  push(row("old"), row("pending", "user"));
  push(row("old"), row("pending", "unconfirmed"));
  push(row("old"), row("pending", "unconfirmed"));
  push(row("old"), row("final", "user"), row("reply1"));
  expect(db.events(r).map((x: any) => x.kind)).toEqual(["reply"]);
  db.unwatch(r);
  push(row("reply2"));
  expect(db.claim("codex", undefined, Date.now() + 2000)).toHaveLength(0);
});
test("no handoff replay, AGY and Codex never share routes", async () => {
  const db = ready();
  db.watch(t, thread, "old");
  db.observe(chat, "01", [row("old"), row("reply")], 3, "4");
  const next = randomUUID();
  db.watch(t, next, "reply");
  db.unwatch(r);
  expect(db.get(chat)?.thread).toBe(next);
  expect(() => db.watch({ ...other, url: t.url }, thread, "")).toThrow();
  db.watch(other, thread, "before");
  db.observe(idOf(other), "01", [row("before"), row("r")], 3, "4");
  expect(db.claim("codex", undefined, Date.now() + 2000)).toHaveLength(0);
  expect(db.claim("agy", next, Date.now() + 2000)).toHaveLength(0);
  expect(db.claim("agy", thread, Date.now() + 2000)).toHaveLength(1);
});
test("no CLI resume of active desktop, warning never counts as a successful wake", async () => {
  const rec: string[][] = [];
  const result = await wake(event, targets, async (args) => {
    rec.push(args);
    return { out: "queued", err: "Warning: resume failed", rc: 0 };
  });
  expect(result).toBe("queued-resume-unconfirmed");
  expect(rec[0].slice(1, 4)).toEqual(["queue", "--thread", thread]);
  expect(rec[0]).not.toContain("exec");
});
test("AGY checks the original agentapi recipient", async () => {
  const old = process.env.ANTIGRAVITY_CONVERSATION_ID;
  try {
    process.env.ANTIGRAVITY_CONVERSATION_ID = thread;
    const n = { ...event, owner: "agy" as const, chat: idOf(other) };
    for (const recipientId of [randomUUID(), thread]) {
      const result = await wake(n, targets, async (args) => {
        expect(args.slice(1, 3)).toEqual(["send-message", thread]);
        return {
          out: JSON.stringify({ response: { sendMessage: { recipientId } } }),
          err: "",
          rc: 0,
        };
      });
      expect(result).toEqual(
        recipientId === thread ? "recipient-confirmed" : "unconfirmed",
      );
    }
  } finally {
    if (old === undefined) delete process.env.ANTIGRAVITY_CONVERSATION_ID;
    else process.env.ANTIGRAVITY_CONVERSATION_ID = old;
  }
});
test("extension contains no dispatch commands or window manipulation", () => {
  const files = build(t, "test");
  expect(Object.keys(files)).toHaveLength(4);
  expect(files["worker.js"] + files["observer.js"]).not.toMatch(
    /\.click\(|\.focus\(|\.reload\(|tabs\.(create|update|remove)|windows\.|\.value\s*=|\.dispatchEvent\(/,
  );
});
test("a second profile and separate agents only notify the subscribed chat once", async () => {
  const db = ready(),
    handle = receive(db, targets, { "01": "secret", "02": "second" });
  db.watch(t, thread, "old", true);
  db.watch(other, randomUUID(), "old", true);
  const rows = [row("old"), row("user", "user"), row("new")];
  await handle(post(rows, chat, "second"));
  expect(db.events(r)).toEqual([]);
  await handle(post(rows));
  await handle(post(rows));
  db.db.exec("UPDATE notices SET at=at-2500");
  let calls = 0;
  const wakeOnce = () =>
    deliver(db, "codex", targets, undefined, async (args) => {
      calls++;
      expect(args[3]).toBe(thread);
      return { out: "queued", err: "", rc: 0 };
    });
  await Promise.all([wakeOnce(), wakeOnce()]);
  expect(calls).toBe(1);
  expect(db.events(r)).toMatchObject([{ kind: "reply", outcome: "queued" }]);
  expect(db.claim("agy")).toHaveLength(0);
});

function outbound(id: string, data?: string, label?: string) {
  return {
    dataset: { messageId: id, messageRole: "user", deliveryStatus: data },
    innerText: "private text: failed to send / 已送达",
    getClientRects: () => [1],
    querySelectorAll: () =>
      label
        ? [
            {
              dataset: {},
              innerText: label,
              getAttribute: (key: string) => (key === "role" ? "status" : null),
            },
          ]
        : [],
  };
}

test("only explicit delivery metadata counts, with uncertainty and conflicts kept quiet", () => {
  const state = (data?: string, label?: string) =>
    deliveryState(outbound("u", data, label) as unknown as HTMLElement);
  for (const badge of [
    "sent",
    "delivered",
    "已送达",
    "已发送",
    "发送成功",
    "Message delivered.",
  ])
    expect(state(undefined, badge)).toBe("delivered");
  for (const badge of [
    "failed",
    "not-sent",
    "未送达",
    "发送失败",
    "Failed to send",
    "消息发送失败，请重试",
  ])
    expect(state(badge)).toBe("failed");
  for (const badge of [
    "未确认送达",
    "未能确认送达",
    "Delivery not confirmed",
    "unconfirmed",
  ])
    expect(state(undefined, badge)).toBe("unconfirmed");
  for (const badge of ["Still sending…", "仍在发送中", "queued", "pending"])
    expect(state(badge)).toBe("sending");
  for (const badge of [
    undefined,
    "resent",
    "unsent draft",
    "not yet delivered",
    "unknown",
  ])
    expect(state(badge)).toBe("waiting");
  expect(state("failed", "未确认送达")).toBe("unconfirmed");
  expect(state("sent", "发送失败")).toBe("unconfirmed");
});

test("serialized Apple Events reader reports explicit status without inspecting message text as a badge", () => {
  const code = script(t, { url: t.url, op: "read", count: 1 });
  for (const badge of [
    "failed",
    "delivered",
    "sending",
    "unconfirmed",
    undefined,
  ]) {
    const row = outbound("u", badge);
    const dom: any = {
      location: { href: t.url },
      getComputedStyle: () => ({ visibility: "visible" }),
      document: {
        readyState: "complete",
        hidden: true,
        querySelectorAll: (s: string) =>
          s === "[data-message-id]" ? [row] : [],
      },
    };
    dom.window = dom.top = dom;
    const tab = { id: () => 7, loading: () => false, url: () => t.url };
    const win = {
      tabs: { whose: () => () => [tab] },
      minimized: () => true,
      activeTab: { id: () => 8 },
    };
    const ctx = {
      Application: () => ({
        running: () => true,
        windows: { whose: () => () => [win] },
        execute: (_: any, { javascript }: any) =>
          runInNewContext(javascript, dom),
      }),
    };
    expect(JSON.parse(runInNewContext(code + "\nrun()", ctx))).toMatchObject({
      status: badge ?? "waiting",
      delivery: badge ?? "waiting",
      userId: "u",
      minimized: true,
      selected: false,
    });
  }
});

test("packaged observer sends terminal metadata only and never sends drafts or badge text", async () => {
  const files = build(t, "test");
  expect(JSON.parse(files["manifest.json"]).version).toBe("4.1.0");
  const messages: any[] = [];
  let scan!: () => Promise<void>;
  let user = outbound("u");
  const ctx: any = {
    document: {
      hidden: true,
      documentElement: {},
      querySelectorAll: () => [user],
    },
    location: { href: t.url },
    MutationObserver: class {
      observe() {}
    },
    setTimeout: () => 1,
    setInterval: (f: any) => {
      scan = f;
      return 2;
    },
    addEventListener() {},
    chrome: {
      runtime: {
        id: "test",
        sendMessage: async (m: any) => {
          messages.push(m);
          return { ok: true, watch: true };
        },
      },
    },
  };
  ctx.window = ctx.top = ctx;
  runInNewContext(files["observer.js"], ctx);
  await Bun.sleep(1);
  for (const label of ["Still sending", "未确认送达", "发送失败", "已送达"]) {
    user = outbound("u", undefined, label);
    scan();
    await Bun.sleep(1);
  }
  expect(messages.slice(1).map((m) => m.rows[0].kind)).toEqual([
    "user",
    "user",
    "failed",
    "delivered",
  ]);
  expect(JSON.stringify(messages)).not.toMatch(
    /private|发送失败|送达|Still sending/,
  );
});

test("same-id status updates notify the originating agent once, independently of reply alerts", async () => {
  for (const target of targets) {
    const db = ready(),
      handle = receive(db, targets, { "01": "secret" });
    const route = { ...r, chat: idOf(target), owner: target.owner };
    db.watch(target, thread, "old", true);
    const push = async (...rows: Row[]) =>
      expect(
        (await handle(post([row("old"), ...rows], route.chat))).status,
      ).toBe(200);
    await push(row("u", "user"));
    await push(row("u", "unconfirmed"));
    expect(db.events(route)).toEqual([]);
    for (let i = 0; i < 3; i++) await push(row("u", "delivered"));
    await push(row("u", "delivered"), row("answer"));
    await push(row("u", "delivered"), row("answer"));
    expect(db.events(route)).toMatchObject([
      { kind: "reply", mid: "answer" },
      { kind: "delivered", mid: "u" },
    ]);
    expect(
      db.claim(target.owner, randomUUID(), Date.now() + 2000),
    ).toHaveLength(0);
    expect(db.claim(target.owner, thread, Date.now() + 2000)).toHaveLength(2);
    expect(db.claim(target.owner, thread, Date.now() + 3000)).toHaveLength(0);
  }
});

test("never replay baseline status or turn a legacy ambiguous warning into a failure", async () => {
  const db = ready(),
    handle = receive(db, targets, { "01": "secret" });
  db.watch(t, thread, "historical");
  await handle(post([row("historical", "delivered")]));
  expect(
    (
      await handle(
        post(
          [row("historical", "user"), row("new", "unconfirmed")],
          chat,
          undefined,
          undefined,
          "4.0.0",
        ),
      )
    ).status,
  ).toBe(200);
  expect(db.events(r)).toHaveLength(0);
  expect(
    (
      await handle(
        post([row("new", "failed")], chat, undefined, undefined, "4.0.0"),
      )
    ).status,
  ).toBe(403);
  for (let i = 0; i < 3; i++) await handle(post([row("new", "failed")]));
  expect(db.events(r)).toMatchObject([{ mid: "new", kind: "failed" }]);
  expect(db.claim("codex", thread, Date.now() + 2000)).toHaveLength(1);
  await handle(post([row("new", "failed")]));
  expect(db.claim("codex", thread, Date.now() + 3000)).toHaveLength(0);
});

test("a stale failure cannot suggest a retry after a later change", () => {
  for (const next of ["delivered", "reply", "unconfirmed", "user"] as const) {
    const db = ready();
    db.watch(t, thread, "old", true);
    const push = (...rows: Row[]) =>
      db.observe(chat, "01", [row("old"), ...rows], 3, "4.1.0");
    push(row("u", "failed"));
    if (next === "reply") push(row("u", "failed"), row("answer"));
    else push(row("u", next));
    expect(
      db.claim("codex", thread, Date.now() + 2000).map((n) => n.kind),
    ).toEqual(next === "delivered" || next === "reply" ? [next] : []);
  }
});

test("failure prompts a decision and success only reports delivery in the correct owner's conversation", async () => {
  const old = process.env.ANTIGRAVITY_CONVERSATION_ID;
  try {
    process.env.ANTIGRAVITY_CONVERSATION_ID = thread;
    for (const target of targets) {
      for (const kind of ["failed", "delivered"] as const) {
        const db = ready(),
          chat = idOf(target);
        db.watch(target, thread, "before", true);
        const snapshot = [row("before"), row("message42", kind)];
        db.observe(chat, "01", snapshot, 7, "4.1.0", Date.now() - 2000);
        const calls: string[][] = [];
        const runner = async (args: string[]) => {
          calls.push(args);
          return {
            rc: 0,
            out: JSON.stringify({
              response: { sendMessage: { recipientId: thread } },
            }),
            err: "",
          };
        };
        for (let n = 0; n < 2; n++)
          await deliver(db, target.owner, targets, thread, runner);
        expect(calls).toHaveLength(1);
        expect(calls[0]).toContain(thread);
        const text = calls[0].find((s) => s.startsWith("Muse 提醒"))!;
        expect(text).toContain("message42");
        expect(text).toContain(
          kind === "failed" ? "判断是否需要重发" : "已送达",
        );
        if (kind === "failed")
          expect(text).toContain("--owner " + target.owner);
        expect(text).not.toContain("muse send");
      }
    }
  } finally {
    if (old === undefined) delete process.env.ANTIGRAVITY_CONVERSATION_ID;
    else process.env.ANTIGRAVITY_CONVERSATION_ID = old;
  }
});
