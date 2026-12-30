import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.CHISPAZO_WRITE_TOKEN = "test-write-token-32chars-ok";
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-client-")), "client.sqlite");
process.env.CHISPAZO_SESSION_LIMIT = "20";
process.env.CHISPAZO_MESSAGE_LIMIT = "20";
process.env.CHISPAZO_CHECKOUT_LIMIT = "6";
process.env.CHISPAZO_CHECKOUT_CLIENT_LIMIT = "1";
process.env.CHISPAZO_CHECKOUT_GLOBAL_LIMIT = "30";
process.env.CHISPAZO_MAX_SESSIONS = "10";
process.env.CHISPAZO_MAX_SESSIONS_PER_CLIENT = "2";
process.env.CHISPAZO_CHARGE_TTL_SECONDS = "900";
process.env.OPENAI_API_KEY = "";
process.env.CHISPAZO_AI_API_KEY = "";
process.env.WHATSAPP_TOKEN = "";
process.env.WHATSAPP_PHONE_NUMBER_ID = "";
process.env.WHATSAPP_APP_SECRET = "";
process.env.WHATSAPP_VERIFY_TOKEN = "";

const { configureWriteAuth } = await import("../server/auth.js");
const { openDb, closeDb, countCustomerSessions } = await import("../server/db.js");
const { handle } = await import("../server/index.js");
const { handleInboundText } = await import("../server/channels/dispatch.js");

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
  const res = await fetch(`${base}/api/cliente/mensaje`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ session_id: sessionId, message_id: messageId, text }),
  });
  return {
    status: res.status,
    body: (await res.json()) as { replies?: { parts: Array<{ text?: string }> } },
  };
}

const first = await openSession();
assert.equal(first.status, 200);
const sessionA = (await first.json()) as { session_id: string };
const second = await openSession();
assert.equal(second.status, 200);
const sessionB = (await second.json()) as { session_id: string };
assert.equal((await openSession()).status, 429);
assert.equal(countCustomerSessions(), 2);

const wa = await handleInboundText({
  channel: "whatsapp",
  peerId: "5215511111111",
  messageId: "wamid.client.1",
  text: "1",
  publicOrigin: base,
});
assert.equal(wa.duplicate, false);
assert.equal(countCustomerSessions(), 3);

assert.equal((await say(sessionA.session_id, "1", "client-a1")).status, 200);
const paid = await say(sessionA.session_id, "pagar", "client-a2");
assert.equal(paid.status, 200);
assert.match(paid.body.replies?.parts[0]?.text || "", /\/pagar\/rx_/);

assert.equal((await say(sessionB.session_id, "1", "client-b1")).status, 200);
const blockedPay = await say(sessionB.session_id, "pagar", "client-b2");
assert.equal(blockedPay.status, 200);
assert.match(blockedPay.body.replies?.parts[0]?.text || "", /demasiados cobros/);

const waPay = await handleInboundText({
  channel: "whatsapp",
  peerId: "5215511111111",
  messageId: "wamid.client.2",
  text: "pagar",
  publicOrigin: base,
});
const waText = waPay.replies?.parts.find((part) => part.type === "text");
assert.match(waText && waText.type === "text" ? waText.text : "", /\/pagar\/rx_/);

server.close();
closeDb();
console.log("OK customer-client");
