import assert from "node:assert/strict";

const { needsPersistedDb } = await import("../api/persist-route.js");

assert.equal(needsPersistedDb("GET", "/health"), false);
assert.equal(needsPersistedDb("GET", "/pagar/ord_abc"), false);
assert.equal(needsPersistedDb("GET", "/verificar/rx_abc"), false);
assert.equal(needsPersistedDb("GET", "/cliente"), false);
assert.equal(needsPersistedDb("GET", "/api/cliente/mensajes"), true);
assert.equal(needsPersistedDb("GET", "/api/pagar/ord_abc"), true);
assert.equal(needsPersistedDb("POST", "/api/cliente/sesion"), true);
assert.equal(needsPersistedDb("POST", "/health"), true);

console.log("OK persist-route");
