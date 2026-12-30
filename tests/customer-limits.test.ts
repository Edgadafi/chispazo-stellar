import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.CHISPAZO_WRITE_TOKEN = "test-write-token-32chars-ok";
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-limits-")), "limits.sqlite");
process.env.CHISPAZO_SESSION_LIMIT = "2";
process.env.CHISPAZO_MESSAGE_LIMIT = "3";
process.env.CHISPAZO_CHECKOUT_LIMIT = "1";
process.env.CHISPAZO_AI_SESSION_LIMIT = "1";
process.env.CHISPAZO_AI_TIMEOUT_MS = "50";
process.env.OPENAI_API_KEY = "test-key";
process.env.CHISPAZO_AI_API_KEY = "";
process.env.OPENAI_BASE_URL = "http://127.0.0.1:9/v1";

const { configureWriteAuth } = await import("../server/auth.js");
const { openDb, closeDb } = await import("../server/db.js");
const { handle } = await import("../server/index.js");
const { resolveIntent } = await import("../server/bots/customer.js");
const { beginPublicRelayerJob, endPublicRelayerJob, publicRelayerBusy } = await import("../server/relayer.js");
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

assert.equal((await openSession()).status, 200);
assert.equal((await openSession()).status, 200);
assert.equal((await openSession()).status, 429);

resetLimits();
const okSession = await openSession();
assert.equal(okSession.status, 200);
const session = (await okSession.json()) as { session_id: string };

async function say(text: string, messageId: string) {
  return fetch(`${base}/api/cliente/mensaje`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ session_id: session.session_id, message_id: messageId, text }),
  });
}

assert.equal((await say("menu", "a1")).status, 200);
assert.equal((await say("1", "a2")).status, 200);
assert.equal((await say("carrito", "a3")).status, 200);
assert.equal((await say("ayuda", "a4")).status, 429);

resetLimits();
assert.equal((await say("pagar", "a5")).status, 200);
assert.equal((await say("1", "a6")).status, 200);
const blocked = await say("pagar", "a7");
assert.equal(blocked.status, 200);
const blockedBody = (await blocked.json()) as { replies?: { parts: Array<{ text?: string }> } };
assert.match(blockedBody.replies?.parts[0]?.text || "", /cobro abierto|demasiados cobros/);

let fetches = 0;
const originalFetch = globalThis.fetch;
globalThis.fetch = (async () => {
  fetches += 1;
  await new Promise((resolve) => setTimeout(resolve, 200));
  return new Response("{}", { status: 500 });
}) as typeof fetch;

resetLimits();
const first = await resolveIntent("quiero un cafe por favor", "ses_model");
assert.equal(first.kind, "unknown");
assert.equal(fetches, 1);
const second = await resolveIntent("otra frase rara", "ses_model");
assert.equal(second.kind, "unknown");
assert.equal(fetches, 1);
globalThis.fetch = originalFetch;

beginPublicRelayerJob(1);
assert.equal(publicRelayerBusy(1), true);
assert.throws(() => beginPublicRelayerJob(1), /relayer_busy/);
endPublicRelayerJob();
assert.equal(publicRelayerBusy(1), false);

server.close();
closeDb();
console.log("OK customer-limits");
