import assert from "node:assert/strict";

const { durablePublicRead, needsPersistedDb, requiresWriteAuth } = await import("../api/persist-route.js");

assert.equal(needsPersistedDb("GET", "/health"), false);
assert.equal(needsPersistedDb("GET", "/pagar/ord_abc"), false);
assert.equal(needsPersistedDb("GET", "/verificar/rx_abc"), false);
assert.equal(needsPersistedDb("GET", "/cliente"), false);
assert.equal(needsPersistedDb("GET", "/logo-chrome.png"), false);
assert.equal(needsPersistedDb("GET", "/logo-chrome-light.png"), false);
assert.equal(needsPersistedDb("GET", "/logo-chrome-lockup.png"), false);
assert.equal(needsPersistedDb("GET", "/logo-chrome-lockup-light.png"), false);
assert.equal(needsPersistedDb("GET", "/api/missing"), false);
assert.equal(needsPersistedDb("GET", "/api/cliente/mensajes"), true);
assert.equal(needsPersistedDb("GET", "/api/pagar/ord_abc"), true);
assert.equal(durablePublicRead("GET", "/api/cliente/mensajes"), true);
assert.equal(durablePublicRead("GET", "/api/pagar/ord_abc"), true);
assert.equal(durablePublicRead("GET", "/api/pagar/ord_abc/qr.png"), true);
assert.equal(durablePublicRead("GET", "/api/verificar/rx_abc"), false);
assert.equal(durablePublicRead("POST", "/api/cliente/mensaje"), false);
assert.equal(needsPersistedDb("POST", "/api/cliente/sesion"), true);
assert.equal(needsPersistedDb("POST", "/health"), false);
assert.equal(needsPersistedDb("HEAD", "/api/cliente/mensajes"), false);
assert.equal(needsPersistedDb("HEAD", "/api/comercio/fiscal"), false);
assert.equal(requiresWriteAuth("POST", "/api/stellar/receivables"), true);
assert.equal(requiresWriteAuth("POST", "/api/cliente/mensaje"), false);
assert.equal(requiresWriteAuth("GET", "/api/comercio/reporte"), true);

console.log("OK persist-route");
