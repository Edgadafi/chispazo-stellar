import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.CHISPAZO_WRITE_TOKEN = "test-write-token-32chars-ok";
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-reads-")), "reads.sqlite");
process.env.CHISPAZO_PUBLIC_READ_LIMIT = "2";

const { configureWriteAuth } = await import("../server/auth.js");
const { openDb, closeDb } = await import("../server/db.js");
const { handle } = await import("../server/index.js");
const { resetLimits } = await import("../server/limits.js");

openDb(process.env.CHISPAZO_DB_PATH);
configureWriteAuth("127.0.0.1");
resetLimits();

const server = createServer((req, res) => {
  handle(req, res).catch(() => {
    res.writeHead(500);
    res.end();
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
if (!address || typeof address === "string") throw new Error("listen_failed");
const base = `http://127.0.0.1:${address.port}`;

assert.equal((await fetch(`${base}/health`)).status, 200);
assert.equal((await fetch(`${base}/health`)).status, 200);
assert.equal((await fetch(`${base}/health`)).status, 429);

resetLimits();
assert.equal((await fetch(`${base}/pagar/ord_demo`)).status, 200);
assert.equal((await fetch(`${base}/verificar/rx_demo`)).status, 200);
assert.equal((await fetch(`${base}/pagar/ord_demo`)).status, 429);

resetLimits();
assert.equal((await fetch(`${base}/api/cliente/mensajes?session_id=missing`)).status, 404);
assert.equal((await fetch(`${base}/api/cliente/mensajes?session_id=missing`)).status, 404);
assert.equal((await fetch(`${base}/api/cliente/mensajes?session_id=missing`)).status, 429);

server.close();
closeDb();
console.log("OK public-read-limit");
