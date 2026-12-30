import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.CHISPAZO_WRITE_TOKEN = "test-write-token-32chars-ok";
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-caps-")), "caps.sqlite");
process.env.CHISPAZO_SESSION_LIMIT = "20";
process.env.CHISPAZO_MESSAGE_LIMIT = "20";
process.env.CHISPAZO_CHECKOUT_LIMIT = "6";
process.env.CHISPAZO_CHECKOUT_GLOBAL_LIMIT = "30";
process.env.CHISPAZO_MAX_SESSIONS = "2";
process.env.CHISPAZO_MAX_INBOUND = "50";
process.env.CHISPAZO_MAX_INBOUND_PER_SESSION = "20";
process.env.CHISPAZO_MAX_INBOUND_PER_CLIENT = "40";
process.env.CHISPAZO_PUBLIC_RETENTION_MS = "500";
process.env.CHISPAZO_CHARGE_TTL_SECONDS = "1";
process.env.OPENAI_API_KEY = "";
process.env.CHISPAZO_AI_API_KEY = "";
process.env.WHATSAPP_TOKEN = "";
process.env.WHATSAPP_PHONE_NUMBER_ID = "";
process.env.WHATSAPP_APP_SECRET = "";
process.env.WHATSAPP_VERIFY_TOKEN = "";

const { configureWriteAuth } = await import("../server/auth.js");
const { openDb, closeDb, countCustomerSessions, countInboundMessages, getOpenOrderForSession } = await import("../server/db.js");
const { handle } = await import("../server/index.js");
const { handleInboundText } = await import("../server/channels/dispatch.js");
const { resetLimits } = await import("../server/limits.js");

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

async function say(sessionId: string, text: string, messageId: string) {
  return fetch(`${base}/api/cliente/mensaje`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ session_id: sessionId, message_id: messageId, text }),
  });
}

const first = await openSession();
assert.equal(first.status, 200);
const sessionA = (await first.json()) as { session_id: string };
const second = await openSession();
assert.equal(second.status, 200);
const sessionB = (await second.json()) as { session_id: string };
await new Promise((resolve) => setTimeout(resolve, 120));
assert.equal((await openSession()).status, 429);
assert.equal(countCustomerSessions(), 2);

assert.equal((await say(sessionA.session_id, "1", "pin-a1")).status, 200);
assert.equal((await say(sessionA.session_id, "pagar", "pin-a2")).status, 200);
assert.equal((await say(sessionB.session_id, "1", "pin-b1")).status, 200);
assert.equal((await say(sessionB.session_id, "pagar", "pin-b2")).status, 200);
assert.ok(getOpenOrderForSession(sessionA.session_id));
assert.ok(getOpenOrderForSession(sessionB.session_id));

await new Promise((resolve) => setTimeout(resolve, 1200));
assert.equal(getOpenOrderForSession(sessionA.session_id)?.status, "open");

const revived = await openSession();
assert.equal(revived.status, 200);
assert.equal(getOpenOrderForSession(sessionA.session_id), null);
assert.equal(getOpenOrderForSession(sessionB.session_id), null);
assert.equal(countCustomerSessions() <= 2, true);

process.env.CHISPAZO_MAX_SESSIONS = "10";
process.env.CHISPAZO_MAX_INBOUND_PER_SESSION = "2";
process.env.CHISPAZO_MAX_INBOUND_PER_CLIENT = "3";
resetLimits();

const capA = await openSession();
assert.equal(capA.status, 200);
const inboundA = (await capA.json()) as { session_id: string };
const capB = await openSession();
assert.equal(capB.status, 200);
const inboundB = (await capB.json()) as { session_id: string };

assert.equal((await say(inboundA.session_id, "menu", "in-a1")).status, 200);
assert.equal((await say(inboundA.session_id, "ayuda", "in-a2")).status, 200);
const beforeSessionCap = countInboundMessages();
assert.equal((await say(inboundA.session_id, "carrito", "in-a3")).status, 429);
assert.equal(countInboundMessages(), beforeSessionCap);

assert.equal((await say(inboundB.session_id, "menu", "in-b1")).status, 200);
const beforeClientCap = countInboundMessages();
assert.equal((await say(inboundB.session_id, "ayuda", "in-b2")).status, 429);
assert.equal(countInboundMessages(), beforeClientCap);

const wa = await handleInboundText({
  channel: "whatsapp",
  peerId: "5215511111111",
  messageId: "wamid.caps.1",
  text: "menu",
  publicOrigin: base,
});
assert.equal(wa.duplicate, false);
assert.equal(countInboundMessages(), beforeClientCap + 1);

server.close();
closeDb();
console.log("OK customer-caps");
