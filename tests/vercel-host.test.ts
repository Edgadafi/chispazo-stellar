import assert from "node:assert/strict";

process.env.CHISPAZO_WRITE_TOKEN = "test-write-token-32chars-ok";
process.env.CHISPAZO_ALLOWED_HOSTS = "";
process.env.VERCEL_URL = "chispazo-stellar-preview.vercel.app";
process.env.VERCEL_PROJECT_PRODUCTION_URL = "chispazo-stellar.vercel.app";
process.env.VERCEL_BRANCH_URL = "chispazo-stellar-git-demo.vercel.app";

const { configureVercelAuth, hostAllowed } = await import("../server/auth.js");

configureVercelAuth();

assert.equal(hostAllowed("chispazo-stellar-preview.vercel.app"), true);
assert.equal(hostAllowed("chispazo-stellar.vercel.app"), true);
assert.equal(hostAllowed("chispazo-stellar-git-demo.vercel.app"), true);
assert.equal(hostAllowed("CHISPAZO-STELLAR.VERCEL.APP:443"), true);
assert.equal(hostAllowed("other-project.vercel.app"), false);
assert.equal(hostAllowed("evil.example"), false);
assert.equal(hostAllowed(""), false);

console.log("OK vercel-host");
