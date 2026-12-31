import assert from "node:assert/strict";
import { Readable } from "node:stream";

process.env.CHISPAZO_WRITE_TOKEN = "test-write-token-32chars-ok";
process.env.CHISPAZO_PUBLIC_READ_LIMIT = "1";

const { configureWriteAuth } = await import("../server/auth.js");
const { gateBeforePersist } = await import("../api/request-gate.js");
const { resetLimits } = await import("../server/limits.js");
const { openDb, closeDb } = await import("../server/db.js");
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-gate-")), "gate.sqlite");
openDb(process.env.CHISPAZO_DB_PATH);
configureWriteAuth("127.0.0.1");
resetLimits();

function req(method: string, url: string, headers: Record<string, string> = {}, body = "") {
  const stream = Readable.from([body]) as Readable & {
    method: string;
    url: string;
    headers: Record<string, string>;
  };
  stream.method = method;
  stream.url = url;
  stream.headers = { host: "127.0.0.1", ...headers };
  return stream;
}

assert.deepEqual(await gateBeforePersist(req("GET", "/health") as never), { action: "handle" });
assert.deepEqual(await gateBeforePersist(req("GET", "/api/missing") as never), { action: "handle" });
assert.deepEqual(await gateBeforePersist(req("HEAD", "/api/cliente/mensajes") as never), { action: "handle" });
assert.deepEqual(await gateBeforePersist(req("HEAD", "/api/comercio/fiscal") as never), { action: "handle" });
assert.deepEqual(
  await gateBeforePersist(req("POST", "/api/stellar/receivables") as never),
  { action: "handle" },
);
assert.deepEqual(await gateBeforePersist(req("GET", "/api/cliente/mensajes?session_id=x") as never), {
  action: "persist-read",
});
assert.deepEqual(await gateBeforePersist(req("GET", "/api/cliente/mensajes?session_id=x") as never), {
  action: "reject",
  status: 429,
  error: "rate_limited",
});

resetLimits();
assert.deepEqual(await gateBeforePersist(req("POST", "/api/cliente/sesion") as never), {
  action: "persist",
});
resetLimits();
assert.deepEqual(await gateBeforePersist(req("POST", "/api/cliente/mensaje") as never), {
  action: "persist",
});
resetLimits();
assert.deepEqual(await gateBeforePersist(req("POST", "/api/pagar/ord_abc/simular") as never), {
  action: "persist",
});

resetLimits();
assert.deepEqual(
  await gateBeforePersist(req("POST", "/webhooks/whatsapp", {}, "{}") as never),
  { action: "reject", status: 401, error: "invalid_signature" },
);

closeDb();
console.log("OK request-gate");
