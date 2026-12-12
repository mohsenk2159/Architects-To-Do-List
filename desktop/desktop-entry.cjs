"use strict";
// Private desktop transport: only the parent host owns this stdin pipe.
// No network shutdown endpoint or credentials are added to the office API.
const readline = require("node:readline");
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  // Durable writes in the local runtime are synchronous. Stop on a fresh event
  // loop turn, after the current callback and its pending microtasks complete.
  setImmediate(() => process.emit("SIGTERM"));
}
const input = readline.createInterface({input: process.stdin, terminal: false});
input.on("line", line => { if (line.trim() === "stop") stop(); });
input.on("close", stop);
require("./server.cjs");
