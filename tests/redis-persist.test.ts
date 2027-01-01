import assert from "node:assert/strict";
import { startFakeUpstash } from "./fake-upstash.js";

const fake = await startFakeUpstash();
process.env.UPSTASH_REDIS_REST_URL = fake.url;
process.env.UPSTASH_REDIS_REST_TOKEN = "test";

const { withPersistedDb, withPersistedDbRead } = await import("../server/blob-persist.js");
const { openDb, closeDb } = await import("../server/db.js");

const put = (key: string) => async () => {
  openDb("/tmp/chispazo-demo.sqlite").prepare("INSERT INTO meta (key, value) VALUES (?, '1')").run(key);
};
const keys = async () =>
  openDb("/tmp/chispazo-demo.sqlite").prepare("SELECT key FROM meta WHERE key LIKE 't_%' ORDER BY key").all().map((r) => r.key);

await Promise.all([withPersistedDb(put("t_a")), withPersistedDb(put("t_b"))]);
assert.deepEqual(await withPersistedDbRead(keys), ["t_a", "t_b"]);

// Una lectura no guarda, y una escritura que falla no deja datos ni lock.
const ver = fake.store.get("chispa:demo:ver");
await withPersistedDbRead(put("t_read"));
await assert.rejects(withPersistedDb(async () => { await put("t_fail")(); throw new Error("boom"); }), /boom/);
assert.equal(fake.store.get("chispa:demo:ver"), ver);
assert.equal(fake.store.has("chispa:demo:lock"), false);
assert.deepEqual(await withPersistedDbRead(keys), ["t_a", "t_b"]);

closeDb();
fake.close();
console.log("OK redis-persist");
