import assert from "node:assert/strict";

const { classifyBlobGet } = await import("../server/blob-persist.js");

assert.equal(classifyBlobGet(null), "missing");
assert.equal(classifyBlobGet({ statusCode: 200, stream: {} }), "ready");
assert.equal(classifyBlobGet({ statusCode: 304, stream: null }), "failed");
assert.equal(classifyBlobGet({ statusCode: 200, stream: null }), "failed");
assert.equal(classifyBlobGet({ statusCode: 503, stream: null }), "failed");

console.log("OK blob-read");
