import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { bindings, install } from "./install";

async function sample() {
  const template = await Bun.file(
    join(import.meta.dir, "managers.example.json"),
  ).json();
  return template.map((t: any) => ({
    ...t,
    url: "https://muse.ai/thread/" + randomUUID(),
  }));
}

test("clean setup creates four passive cards and preserves local keys on repeat", async () => {
  const base = await mkdtemp(join(tmpdir(), "muse-offline-"));
  try {
    const src = join(base, "sample.json");
    const entries = await sample();
    await writeFile(src, JSON.stringify(entries));
    const { launcher, cards } = await install(base, src);
    const keys = join(base, ".local/share/muse-direct/profiles.json");
    const first = await readFile(keys, "utf8");
    for (const lane of ["01", "02", "03", "04"]) {
      const dir = join(cards, "Muse-" + lane);
      const manifest = await Bun.file(join(dir, "manifest.json")).json();
      expect(manifest.name).toContain(lane);
      expect(manifest.permissions).toEqual(["scripting"]);
      expect(await readFile(join(dir, "config.js"), "utf8")).toContain(
        JSON.parse(first)[lane],
      );
    }
    await install(base, src);
    expect(await readFile(keys, "utf8")).toBe(first);
    const check = Bun.spawnSync([launcher, "--help"], {
      env: { ...process.env, HOME: base },
    });
    expect(check.exitCode).toBe(0);
    expect(check.stdout.toString()).toContain("muse watch");
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
test("incomplete, duplicate and mismatched manager bindings are rejected", async () => {
  const items = await sample();
  expect(() => bindings(items.slice(1))).toThrow();
  expect(() =>
    bindings(
      items.map((t: any, i: number) => (i ? t : { ...t, url: items[1].url })),
    ),
  ).toThrow();
  expect(() =>
    bindings(
      items.map((t: any, i: number) => (i ? t : { ...t, name: "Wrong" })),
    ),
  ).toThrow();
});
