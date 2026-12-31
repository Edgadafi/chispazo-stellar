import assert from "node:assert/strict";

const { clientKey } = await import("../server/limits.js");

const spoofed = {
  socket: { remoteAddress: "127.0.0.1" },
  headers: { "x-forwarded-for": "203.0.113.9, 198.51.100.2" },
};

delete process.env.VERCEL;
assert.equal(clientKey(spoofed), "127.0.0.1");

process.env.VERCEL = "1";
assert.equal(clientKey(spoofed), "203.0.113.9");
delete process.env.VERCEL;

console.log("OK client-key");
