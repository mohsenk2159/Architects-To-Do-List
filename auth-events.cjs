"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const MAX_BYTES = 1024 * 1024;

// Keep a small, bounded authentication log separate from business state. It
// contains keyed-context fingerprints, never raw usernames or IP addresses.
module.exports = function createAuthEventLog({ filePath, officeId, clock = Date.now, maxBytes = MAX_BYTES }) {
  if (typeof filePath !== "string" || typeof officeId !== "string" || !officeId) throw new TypeError("filePath and officeId are required");
  const target = path.resolve(filePath);
  const fingerprintKey = crypto.randomBytes(32);
  const fingerprint = value => crypto.createHmac("sha256", fingerprintKey).update(`office-auth-event-v1\0${officeId}\0${value}`).digest("hex");

  function append(event) {
    if (!event || !["login_failed", "login_rate_limited"].includes(event.kind)) return false;
    const row = {
      at: new Date(clock()).toISOString(),
      event: event.kind,
      accountFingerprint: fingerprint(typeof event.account === "string" ? event.account.slice(0, 100) : "<invalid>"),
      peerFingerprint: fingerprint(typeof event.peer === "string" ? event.peer.slice(0, 128) : "unknown")
    };
    const line = Buffer.from(JSON.stringify(row) + "\n", "utf8");
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      let current = Buffer.alloc(0);
      try {
        const stat = fs.lstatSync(target);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > maxBytes) return false;
        current = fs.readFileSync(target);
      } catch (error) { if (error.code !== "ENOENT") return false; }

      let next = Buffer.concat([current, line]);
      if (next.length > maxBytes) {
        // Retain the newest complete events while keeping the file bounded.
        const lines = next.toString("utf8").split("\n").filter(Boolean);
        const kept = [];
        let size = 0;
        for (let index = lines.length - 1; index >= 0; index--) {
          const candidate = Buffer.byteLength(lines[index]) + 1;
          if (size + candidate > maxBytes) break;
          kept.push(lines[index]);
          size += candidate;
        }
        next = Buffer.from(kept.reverse().join("\n") + "\n", "utf8");
      }

      const temporary = `${target}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
      try {
        fs.writeFileSync(temporary, next, { mode: 0o600, flag: "wx" });
        try {
          const stat = fs.lstatSync(target);
          if (!stat.isFile() || stat.isSymbolicLink()) return false;
        } catch (error) { if (error.code !== "ENOENT") return false; }
        fs.renameSync(temporary, target);
      } finally { try { fs.unlinkSync(temporary); } catch {} }
      return true;
    } catch { return false; }
  }

  return { append, maxBytes };
};
