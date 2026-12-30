import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.CHISPAZO_WRITE_TOKEN = "test-write-token-32chars-ok";
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-lock-")), "lock.sqlite");
process.env.CHISPAZO_SESSION_LIMIT = "20";
process.env.CHISPAZO_MESSAGE_LIMIT = "2";
process.env.CHISPAZO_MAX_SESSIONS = "2";
process.env.CHISPAZO_MAX_INBOUND = "3";
process.env.CHISPAZO_PUBLIC_RETENTION_MS = "500";
process.env.OPENAI_API_KEY = "";
process.env.CHISPAZO_AI_API_KEY = "";

const { configureWriteAuth } = await import("../server/auth.js");
const { openDb, closeDb, countInboundMessages, countCustomerSessions } = await import("../server/db.js");
const { handle } = await import("../server/index.js");

openDb(process.env.CHISPAZO_DB_PATH);
configureWriteAuth("127.0.0.1");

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

async function openSession() {
  return fetch(`${base}/api/cliente/sesion`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
}

const first = await openSession();
assert.equal(first.status, 200);
const session = (await first.json()) as { session_id: string };
assert.equal((await openSession()).status, 200);
await new Promise((resolve) => setTimeout(resolve, 120));
assert.equal((await openSession()).status, 429);
assert.equal(countCustomerSessions(), 2);

async function say(text: string, messageId: string) {
  return fetch(`${base}/api/cliente/mensaje`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ session_id: session.session_id, message_id: messageId, text }),
  });
}

assert.equal((await say("menu", "lock-1")).status, 200);
assert.equal((await say("ayuda", "lock-2")).status, 200);
assert.equal(countInboundMessages(), 2);
assert.equal((await say("carrito", "lock-3")).status, 429);
assert.equal(countInboundMessages(), 2);

await new Promise((resolve) => setTimeout(resolve, 650));
const revived = await openSession();
assert.equal(revived.status, 200);
assert.equal(countCustomerSessions() <= 2, true);

const revivedSession = (await revived.json()) as { session_id: string };
const afterExpiry = await fetch(`${base}/api/cliente/mensaje`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ session_id: revivedSession.session_id, message_id: "lock-4", text: "menu" }),
});
assert.equal(afterExpiry.status, 200);

server.close();
closeDb();
console.log("OK customer-lock");
