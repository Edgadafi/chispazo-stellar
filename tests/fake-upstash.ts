/** Upstash REST mínimo en memoria, solo para pruebas. */
import { createServer } from "node:http";

export async function startFakeUpstash() {
  const store = new Map<string, string>();
  const expires = new Map<string, number>();
  const commands: string[][] = [];
  const control = { failRenew: false };
  const alive = (key: string) => {
    const until = expires.get(key);
    if (until && Date.now() >= until) {
      store.delete(key);
      expires.delete(key);
      return false;
    }
    return store.has(key);
  };
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      if (req.method !== "POST" || !body) {
        res.end(JSON.stringify({ result: null }));
        return;
      }
      const parsed = JSON.parse(body) as string[];
      commands.push(parsed);
      const [cmd, ...a] = parsed;
      let result: unknown = null;
      if (cmd === "GET") result = alive(a[0]!) ? store.get(a[0]!) ?? null : null;
      if (cmd === "MGET") result = a.map((key) => (alive(key) ? store.get(key) ?? null : null));
      if (cmd === "SET" && !(a.includes("NX") && alive(a[0]!))) {
        store.set(a[0]!, a[1]!);
        const px = a.indexOf("PX");
        if (px >= 0) expires.set(a[0]!, Date.now() + Number(a[px + 1]));
        else expires.delete(a[0]!);
        result = "OK";
      }
      if (cmd === "INCR") {
        const next = Number((alive(a[0]!) ? store.get(a[0]!) : "0") || "0") + 1;
        store.set(a[0]!, String(next));
        result = next;
      }
      if (cmd === "PEXPIRE") {
        if (!alive(a[0]!)) result = 0;
        else {
          expires.set(a[0]!, Date.now() + Number(a[1]));
          result = 1;
        }
      }
      if (cmd === "EVAL") {
        const script = String(a[0] || "");
        const count = Number(a[1]);
        const keys = a.slice(2, 2 + count);
        const args = a.slice(2 + count);
        result = 0;
        if (script.includes("INCR")) {
          const next = Number((alive(keys[0]!) ? store.get(keys[0]!) : "0") || "0") + 1;
          store.set(keys[0]!, String(next));
          result = next > Number(args[1]) ? 0 : 1;
        } else if (script.toLowerCase().includes("pexpire")) {
          if (alive(keys[0]!) && store.get(keys[0]!) === args[0] && !control.failRenew) {
            expires.set(keys[0]!, Date.now() + Number(args[1]));
            result = 1;
          }
        } else if (count === 1) {
          if (alive(keys[0]!) && store.get(keys[0]!) === args[0]) {
            store.delete(keys[0]!);
            expires.delete(keys[0]!);
            result = 1;
          }
        } else if (count === 3) {
          const holder = alive(keys[0]!) ? store.get(keys[0]!) : undefined;
          if (!holder || holder === args[0]) {
            store.set(keys[1]!, args[1]!);
            store.set(keys[2]!, args[2]!);
            result = 1;
          }
        }
      }
      res.end(JSON.stringify({ result }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return { url: `http://127.0.0.1:${port}`, store, commands, control, close: () => server.close() };
}
