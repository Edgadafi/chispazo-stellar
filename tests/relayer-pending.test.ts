import assert from "node:assert/strict";
import { pendingHashFromError } from "../server/relayer.js";

const hash = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const sdkError = new Error(
  `Waited 30 seconds for transaction to complete, but it did not. Returning anyway. Check the transaction status manually. Sent transaction: ${JSON.stringify(
    { hash, status: "PENDING" },
    null,
    2,
  )}`,
);

assert.equal(pendingHashFromError(sdkError), hash);
assert.equal(pendingHashFromError({ txHash: hash }), hash);
assert.equal(pendingHashFromError(new Error("no hash here")), "");

console.log("OK relayer-pending");
