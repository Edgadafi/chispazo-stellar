import assert from "node:assert/strict";

const started: number[] = [];
const finished: number[] = [];
let active = 0;
let maxActive = 0;

async function fakeSubmit(id: number) {
  active += 1;
  maxActive = Math.max(maxActive, active);
  started.push(id);
  await new Promise((resolve) => setTimeout(resolve, 20));
  finished.push(id);
  active -= 1;
}

let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work, work);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

await Promise.all([enqueue(() => fakeSubmit(1)), enqueue(() => fakeSubmit(2)), enqueue(() => fakeSubmit(3))]);
assert.deepEqual(started, [1, 2, 3]);
assert.deepEqual(finished, [1, 2, 3]);
assert.equal(maxActive, 1);

console.log("OK relayer-queue");
