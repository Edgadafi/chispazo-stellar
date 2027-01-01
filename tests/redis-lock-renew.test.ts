import assert from "node:assert/strict";
import { startFakeUpstash } from "./fake-upstash.js";

const fake = await startFakeUpstash();
process.env.UPSTASH_REDIS_REST_URL = fake.url;
process.env.UPSTASH_REDIS_REST_TOKEN = "test";
process.env.CHISPAZO_REDIS_LOCK_MS = "400";

const { withPersistedDb, withPersistedDbRead } = await import("../server/blob-persist.js");
const { openDb, closeDb } = await import("../server/db.js");

const put = (key: string) => async () => {
  openDb("/tmp/chispazo-demo.sqlite").prepare("INSERT INTO meta (key, value) VALUES (?, '1')").run(key);
};
const keys = async () =>
  openDb("/tmp/chispazo-demo.sqlite").prepare("SELECT key FROM meta WHERE key LIKE 't_%' ORDER BY key").all().map((r) => r.key);

let overlapping = false;
let inside = 0;
const slow = async (key: string) => {
  inside += 1;
  if (inside > 1) overlapping = true;
  await put(key)();
  await new Promise((resolve) => setTimeout(resolve, 900));
  inside -= 1;
};

await Promise.all([
  withPersistedDb(() => slow("t_slow_a")),
  withPersistedDb(() => slow("t_slow_b")),
]);

assert.equal(overlapping, false);
assert.equal(fake.store.has("chispa:demo:lock"), false);
assert.deepEqual(await withPersistedDbRead(keys), ["t_slow_a", "t_slow_b"]);

closeDb();
fake.close();
console.log("OK redis-lock-renew");
