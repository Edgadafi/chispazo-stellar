import assert from "node:assert/strict";
import { createServer } from "node:http";
import { startFakeUpstash } from "./fake-upstash.js";

const fake = await startFakeUpstash();
process.env.UPSTASH_REDIS_REST_URL = fake.url;
process.env.UPSTASH_REDIS_REST_TOKEN = "test";
process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.CHISPAZO_WRITE_TOKEN = "test-write-token-32chars-ok";
process.env.CHISPAZO_PUBLIC_READ_LIMIT = "2";

const { configureWriteAuth } = await import("../server/auth.js");
const { withPersistedDb, withPersistedDbRead } = await import("../server/blob-persist.js");
const { handle } = await import("../server/index.js");
const { gateBeforePersist } = await import("../api/request-gate.js");
const { resetLimits } = await import("../server/limits.js");
const { closeDb } = await import("../server/db.js");

configureWriteAuth("127.0.0.1");
resetLimits();

const server = createServer((req, res) => {
  void (async () => {
    const gate = await gateBeforePersist(req);
    if (gate.action === "reject") {
      res.writeHead(gate.status, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: gate.error }));
      return;
    }
    if (gate.action === "persist") await withPersistedDb(() => handle(req, res));
    else if (gate.action === "persist-read") await withPersistedDbRead(() => handle(req, res));
    else await handle(req, res);
  })().catch(() => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
if (!address || typeof address === "string") throw new Error("listen_failed");
const base = `http://127.0.0.1:${address.port}`;

assert.equal((await fetch(`${base}/api/cliente/mensajes?session_id=missing`)).status, 404);
assert.equal((await fetch(`${base}/api/cliente/mensajes?session_id=missing`)).status, 404);

// Otra instancia no comparte la memoria del gate. El tope durable sigue en Redis.
resetLimits();
assert.equal((await fetch(`${base}/api/cliente/mensajes?session_id=missing`)).status, 429);
const rateKeys = [...fake.store.keys()].filter((key) => key.startsWith("chispa:rl:read:"));
assert.equal(rateKeys.length, 1);
assert.equal(fake.store.get(rateKeys[0]!), "3");

server.close();
closeDb();
fake.close();
console.log("OK redis-read-limit");
