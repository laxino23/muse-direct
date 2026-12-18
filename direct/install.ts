import { homedir } from "node:os";
import { randomBytes } from "node:crypto";
import { mkdir, writeFile, rename, lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { home, resolveTarget, type Target } from "./chrome";
import { build } from "./package";
import { uuid } from "./alerts";
import assert from "node:assert/strict";

const optional = async (path: string) =>
  lstat(path).catch((e) => {
    if (e.code !== "ENOENT") throw e;
    return undefined;
  });
async function put(path: string, content: string, mode = 0o600) {
  const old = await optional(path);
  if (old && !old.isFile()) throw Error("Unexpected file type at " + path);
  if (old && (await readFile(path, "utf8")) === content) return;
  const tmp = path + ".tmp-" + process.pid;
  await writeFile(tmp, content, { flag: "wx", mode });
  await rename(tmp, path);
}

export function bindings(raw: unknown): Target[] {
  assert(
    Array.isArray(raw) && raw.length === 8,
    "Supply four pairs of manager URLs",
  );
  const targets = raw.map(({ owner, lane, name, url }) => ({
    owner,
    lane,
    name,
    url,
  }));
  for (const lane of ["01", "02", "03", "04"]) {
    const codex = resolveTarget(targets, "codex", lane);
    const agy = resolveTarget(targets, "agy", lane);
    assert(
      codex.name === agy.name &&
        typeof codex.name === "string" &&
        /^[\p{L}\d _-]{1,48}$/u.test(codex.name),
      "Both managers must use the same account name",
    );
    for (const t of [agy, codex])
      assert(
        uuid.test(t.url.split("/").at(-1)!),
        "Replace every placeholder with a manager UUID",
      );
  }
  return targets;
}

export async function install(base: string, src: string) {
  const bin = join(base, ".local/bin");
  const dir = join(base, ".local/share/muse-direct");
  const launcher = join(bin, "muse");
  const old = await optional(launcher);
  if (
    old &&
    (!old.isFile() ||
      !(await readFile(launcher, "utf8")).startsWith(
        "#!/bin/sh\n# muse-direct launcher\n",
      ))
  )
    throw Error("Existing muse command is unrelated");
  const targets = bindings(JSON.parse(await readFile(src, "utf8")));
  const secrets = join(dir, "profiles.json");
  const existing = await optional(secrets);
  if (existing && !existing.isFile()) throw Error("Unexpected profile file");
  const keys: Record<string, string> = existing
    ? JSON.parse(await readFile(secrets, "utf8"))
    : {};
  const accounts = targets.filter((t) => t.owner === "codex");
  for (const t of accounts) {
    if (!existing) keys[t.lane] = randomBytes(32).toString("hex");
    assert(/^[a-f0-9]{64}$/.test(keys[t.lane]), "Incomplete profile keys");
  }
  assert(
    new Set(accounts.map((t) => keys[t.lane])).size === 4,
    "Each Chrome profile needs a distinct key",
  );
  await mkdir(bin, { recursive: true, mode: 0o755 });
  await mkdir(dir, { recursive: true, mode: 0o700 });
  if (!existing)
    await writeFile(secrets, JSON.stringify(keys), { flag: "wx", mode: 0o600 });
  await put(join(dir, "managers.json"), JSON.stringify(targets, null, 2));
  for (const f of [
    "page.ts",
    "chrome.ts",
    "alerts.ts",
    "listener.ts",
    "cli.ts",
  ])
    await put(join(dir, f), await readFile(join(import.meta.dir, f), "utf8"));
  const cards = join(dir, "extensions");
  for (const t of accounts) {
    const path = join(cards, "Muse-" + t.lane);
    await mkdir(path, { recursive: true, mode: 0o700 });
    if (!(await lstat(path)).isDirectory())
      throw Error("Unexpected extension directory");
    for (const [file, text] of Object.entries(build(t, keys[t.lane])))
      await put(join(path, file), text);
  }
  const exe = Bun.which("bun") || process.execPath;
  await put(
    launcher,
    "#!/bin/sh\n# muse-direct launcher\nexec " +
      "'" +
      exe.replaceAll("'", "'\\''") +
      "'" +
      ' "$HOME/.local/share/muse-direct/cli.ts" "$@"\n',
    0o700,
  );
  return { launcher, cards };
}
if (import.meta.main)
  console.log(
    await install(homedir(), process.argv[2] || join(home, "managers.json")),
  );
