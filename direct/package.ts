import { join } from "node:path";
import { readFileSync } from "node:fs";
import type { Target } from "./chrome";
import { deliveryState } from "./page";
const manifests = (lane: string, name: string) => ({
  manifest_version: 3,
  name: "Muse Replies " + lane + " · " + name,
  version: "4.1.0",
  description:
    "Notify the originating Codex or AGY conversation when a watched Muse chat changes.",
  permissions: ["scripting"],
  host_permissions: ["https://muse.ai/*", "http://127.0.0.1/*"],
  content_scripts: [
    {
      matches: ["https://muse.ai/*"],
      js: ["observer.js"],
      run_at: "document_idle",
    },
  ],
  background: { service_worker: "worker.js" },
  action: { default_title: "Reconnect existing Muse pages" },
});
export function build(t: Target, secret: string) {
  return {
    "observer.js": `((deliveryState) => {\n${readFileSync(join(import.meta.dir, "observer.js"), "utf8")}\n})(${deliveryState.toString()});\n`,
    "worker.js": readFileSync(join(import.meta.dir, "worker.js"), "utf8"),
    "config.js": "const profileKey=" + JSON.stringify(secret) + "\n",
    "manifest.json": JSON.stringify(manifests(t.lane, t.name), null, 2),
  };
}
