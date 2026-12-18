import { deliveryState, page, type Request } from "./page";
import { homedir } from "node:os";
import { join } from "node:path";
export const home = join(homedir(), ".local", "share", "muse-direct");
export type Owner = "codex" | "agy";
export type Target = { owner: Owner; lane: string; name: string; url: string };
export function resolveTarget(targets: Target[], owner: Owner, lane: string) {
  const hits = targets.filter(
    (t) =>
      t.owner === owner &&
      (t.lane === lane.padStart(2, "0") || t.name === lane),
  );
  const t = hits[0];
  if (
    hits.length !== 1 ||
    !/^0[1-4]$/.test(t.lane) ||
    !/^https:\/\/muse\.ai\/thread\/[a-f0-9-]{36}$/.test(t.url) ||
    targets.filter((x) => x.url === t.url).length !== 1
  )
    throw Error("Expected one dedicated manager. Choose 01–04 or its name.");
  return t;
}
// Run through stdin. No shell interpolation, window activation or tab selection.
export function script(t: Target, req: Request, tab?: string) {
  const code =
    "(()=>{try{return JSON.stringify((" +
    page.toString() +
    ")(" +
    JSON.stringify(req) +
    "," +
    deliveryState.toString() +
    "))}catch(e){return JSON.stringify({error:String(e.message)})}})()";
  return `function run(){
    var c=Application("Google Chrome")
    if(!c.running()) throw Error("Chrome is not running")
    var ws=c.windows.whose({givenName:${JSON.stringify("Muse " + t.lane + " · " + t.name)}})()
    if(ws.length!==1)throw Error("Dedicated window missing or ambiguous")
    var w=ws[0],url=${JSON.stringify(t.url)},tabs=w.tabs.whose({url:url})()
    if(tabs.length!==1)throw Error("Expected one open manager tab: "+url)
    var target=tabs[0],id=String(target.id()), expected=${JSON.stringify(tab ?? "")}
    if((expected&&id!==expected)||target.loading()||target.url()!==url) throw Error("Manager changed or loading")
    var value=c.execute(target,{javascript:${JSON.stringify(code)}})
    if(typeof value!=='string')throw Error("No browser response. Inspect the original page before another send.")
    return JSON.stringify({tab:id,minimized:w.minimized(),selected:String(w.activeTab.id())===id,...JSON.parse(value)})
  }`;
}
export type View = {
  status: string;
  delivery?: ReturnType<typeof deliveryState>;
  tab: string;
  minimized: boolean;
  selected: boolean;
  hidden?: boolean;
  matches?: boolean;
  cursor?: string;
  userId?: string;
  replies?: string[];
  error?: string;
};
export async function chrome(
  t: Target,
  req: Request,
  tab?: string,
): Promise<View> {
  const p = Bun.spawn(["/usr/bin/osascript", "-l", "JavaScript", "-"], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  const timer = setTimeout(() => p.kill(), 12000);
  try {
    p.stdin.write(script(t, req, tab));
    p.stdin.end();
    const [out, err, rc] = await Promise.all([
      new Response(p.stdout).text(),
      new Response(p.stderr).text(),
      p.exited,
    ]);
    if (rc !== 0)
      throw Error(err.trim().slice(0, 300) || "Chrome did not respond");
    const r = JSON.parse(out);
    if (r.error) throw Error(r.error);
    return r;
  } finally {
    clearTimeout(timer);
  }
}
