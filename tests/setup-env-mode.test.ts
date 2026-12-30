import assert from "node:assert/strict";
import { mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { upsertEnv } from "../server/setup-testnet.js";

const dir = mkdtempSync(join(tmpdir(), "chispazo-env-"));
const path = join(dir, ".env");
writeFileSync(path, "STELLAR_NETWORK=testnet\n", { mode: 0o644 });
upsertEnv({ STELLAR_RELAYER_SECRET: "SXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX" }, path);
const mode = statSync(path).mode & 0o777;
assert.equal(mode, 0o600);

console.log("OK setup-env-mode");
