"use strict";
const assert = require("node:assert/strict");
const createLoginRate = require("../login-rate.cjs");

const rate = createLoginRate({clock: () => 1_000_000, windowMs: 900_000, maxBuckets: 8});
for (let index = 0; index < 1024; index++) {
  const login = `unknown-${index}`;
  const admitted = rate.check(login, "attacker-peer", false);
  assert.equal(admitted, index < 40);
  if (admitted) rate.failure(login, "attacker-peer", false);
}

// Unknown usernames must not consume account slots and block real accounts.
assert.equal(rate.check("real-office-user", "second-peer", true), true);
rate.failure("real-office-user", "second-peer", true);
assert.equal(rate.check("another-real-user", "fresh-peer", true), true);

// Peer thresholds still stop a single source from continuing to probe.
const blocked = createLoginRate({clock: () => 1_000_000, windowMs: 900_000, maxBuckets: 8});
for (let index = 0; index < 40; index++) blocked.failure(`missing-${index}`, "one-peer", false);
assert.equal(blocked.check("known-user", "one-peer", true), false);
assert.equal(blocked.check("known-user", "other-peer", true), true);
console.log("PASS unknown usernames cannot exhaust account buckets; peer throttling remains active");
