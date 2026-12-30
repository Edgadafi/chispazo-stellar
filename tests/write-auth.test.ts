import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.CHISPAZO_WRITE_TOKEN = "test-write-token-32chars-ok";
process.env.CHISPAZO_TLS_CERT = "";
process.env.CHISPAZO_TLS_KEY = "";
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-auth-")), "auth.sqlite");

const { configureWriteAuth } = await import("../server/auth.js");
const { openDb, closeDb } = await import("../server/db.js");
const { handle } = await import("../server/index.js");

openDb(process.env.CHISPAZO_DB_PATH);
const auth = configureWriteAuth("127.0.0.1");

process.env.CHISPAZO_WRITE_TOKEN = "";
assert.throws(() => configureWriteAuth("0.0.0.0"), /write_token_required_for_public_host/);
process.env.CHISPAZO_WRITE_TOKEN = "test-write-token-32chars-ok";
assert.throws(() => configureWriteAuth("0.0.0.0"), /tls_required_for_public_host|allowed_hosts_required_for_public_bind/);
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

const page = await fetch(`${base}/`);
const html = await page.text();
assert.equal(page.status, 200);
assert.doesNotMatch(html, /chispazo-write-token/);
assert.doesNotMatch(html, new RegExp(auth.token));
assert.match(html, /id="write-token"/);

const reboundStatus = await new Promise<number>((resolve, reject) => {
  const req = httpRequest(
    { hostname: "127.0.0.1", port: address.port, path: "/", headers: { host: "evil.example" } },
    (res) => {
      res.resume();
      resolve(res.statusCode || 0);
    },
  );
  req.on("error", reject);
  req.end();
});
assert.equal(reboundStatus, 403);

const denied = await fetch(`${base}/api/stellar/receivables`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ merchant_ref: "local_demo", amount_cents: 10000 }),
});
assert.equal(denied.status, 401);

const cross = await fetch(`${base}/api/stellar/receivables`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    authorization: `Bearer ${auth.token}`,
    origin: "https://evil.example",
  },
  body: JSON.stringify({ merchant_ref: "local_demo", amount_cents: 10000 }),
});
assert.equal(cross.status, 403);

const issued = await fetch(`${base}/api/stellar/receivables`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    authorization: `Bearer ${auth.token}`,
  },
  body: JSON.stringify({ merchant_ref: "local_demo", amount_cents: 10000 }),
});
assert.equal(issued.status, 201);
const row = await issued.json() as { id: string; status: string };
assert.equal(row.status, "issued");

const readDenied = await fetch(`${base}/api/stellar/receivables/${row.id}`);
assert.equal(readDenied.status, 401);
const readDeniedBody = await readDenied.json() as { merchant_ref?: string; payment_ref?: string };
assert.equal(readDeniedBody.merchant_ref, undefined);
assert.equal(readDeniedBody.payment_ref, undefined);

const readOk = await fetch(`${base}/api/stellar/receivables/${row.id}`, {
  headers: { authorization: `Bearer ${auth.token}` },
});
assert.equal(readOk.status, 200);
const readRow = await readOk.json() as { id: string; merchant_ref: string };
assert.equal(readRow.id, row.id);
assert.equal(readRow.merchant_ref, "local_demo");

server.close();
closeDb();
console.log("OK write-auth");
