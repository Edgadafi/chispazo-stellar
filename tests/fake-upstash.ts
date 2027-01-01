/** Upstash REST mínimo en memoria, solo para pruebas. */
import { createServer } from "node:http";

export async function startFakeUpstash() {
  const store = new Map<string, string>();
  const commands: string[][] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const parsed = JSON.parse(body) as string[];
      commands.push(parsed);
      const [cmd, ...a] = parsed;
      let result: unknown = null;
      if (cmd === "GET") result = store.get(a[0]!) ?? null;
      if (cmd === "MGET") result = a.map((key) => store.get(key) ?? null);
      if (cmd === "SET" && !(a.includes("NX") && store.has(a[0]!))) {
        store.set(a[0]!, a[1]!);
        result = "OK";
      }
      if (cmd === "INCR") {
        const next = Number(store.get(a[0]!) || "0") + 1;
        store.set(a[0]!, String(next));
        result = next;
      }
      if (cmd === "PEXPIRE") result = store.has(a[0]!) ? 1 : 0;
      if (cmd === "EVAL") {
        const script = String(a[0] || "");
        const count = Number(a[1]);
        const keys = a.slice(2, 2 + count);
        const args = a.slice(2 + count);
        result = 0;
        if (script.includes("INCR")) {
          const next = Number(store.get(keys[0]!) || "0") + 1;
          store.set(keys[0]!, String(next));
          result = next > Number(args[1]) ? 0 : 1;
        } else if (store.get(keys[0]!) === args[0]) {
          if (count === 1) store.delete(keys[0]!);
          else {
            store.set(keys[1]!, args[1]!);
            store.set(keys[2]!, args[2]!);
          }
          result = 1;
        }
      }
      res.end(JSON.stringify({ result }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return { url: `http://127.0.0.1:${port}`, store, commands, close: () => server.close() };
}
