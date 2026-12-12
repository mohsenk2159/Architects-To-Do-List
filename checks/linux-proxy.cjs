"use strict";
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const { issueSetupToken } = require("./setup-fixture.cjs");

const root = path.resolve(__dirname, "..");
const work = path.resolve(root, "../../work");
fs.mkdirSync(work, { recursive: true });
const scratch = fs.mkdtempSync(path.join(work, "linux-proxy-"));
const dataDir = path.join(scratch, "data");

function request(port, method, urlPath, headers = {}, bodyObj) {
  return new Promise((resolve, reject) => {
    const payload = bodyObj ? Buffer.from(JSON.stringify(bodyObj), "utf8") : null;
    const req = http.request({
      host: "127.0.0.1",
      port,
      method,
      path: urlPath,
      headers: {
        ...headers,
        ...(payload ? { "Content-Type": "application/json", "Content-Length": payload.length } : {})
      }
    }, res => {
      const chunks = [];
      res.on("data", chunk => chunks.push(chunk));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let parsed = text;
        try { parsed = JSON.parse(text); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, body: parsed });
      });
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

(async () => {
  const token = issueSetupToken(dataDir);
  const password = "ProxyTest_" + crypto.randomBytes(12).toString("hex");
  const child = spawn(process.execPath, [path.join(root, "server.cjs")], {
    cwd: root,
    env: {
      ...process.env,
      PORT: "0",
      ARCHOFFICE_BIND: "loopback",
      ARCHOFFICE_DATA_DIR: dataDir,
      ARCHOFFICE_TRUST_PROXY: "1",
      ARCHOFFICE_PUBLIC_ORIGINS: "https://office.example.com,http://studio.local:8080"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  let stderr = "";
  child.stderr.on("data", c => { stderr += c; });
  const ready = await new Promise((resolve, reject) => {
    const rl = createInterface({ input: child.stdout });
    rl.on("line", line => {
      if (line.startsWith("{")) {
        rl.close();
        resolve(JSON.parse(line));
      }
    });
    child.once("exit", code => reject(new Error(`Server exited early (${code}): ${stderr}`)));
  });

  try {
    const port = Number(new URL(ready.url).port);
    assert.deepEqual(ready.publicUrls, ["https://office.example.com", "http://studio.local:8080"]);
    console.log("PASS Public origins exposed in server startup metadata");

    const badHost = await request(port, "GET", "/api/health", { Host: "evil.example" });
    assert.equal(badHost.status, 403);
    console.log("PASS Unknown Host rejected with 403");

    const badOrigin = await request(port, "POST", "/api/login", {
      Host: "office.example.com",
      Origin: "https://evil.example"
    }, { login: "boss", password });
    assert.equal(badOrigin.status, 403);
    console.log("PASS Unknown Origin rejected with 403");

    const proxySetup = await request(port, "POST", "/api/setup", {
      Host: "office.example.com",
      Origin: "https://office.example.com",
      "X-Forwarded-Proto": "https",
      "X-Forwarded-For": "203.0.113.10"
    }, { token, officeName: "دفتر تست", name: "مدیر", login: "owner1", password });
    assert.equal(proxySetup.status, 403);
    console.log("PASS Proxied remote X-Forwarded-For cannot call initial /api/setup");

    const localSetup = await request(port, "POST", "/api/setup", {
      Host: `127.0.0.1:${port}`,
      Origin: `http://127.0.0.1:${port}`
    }, { token, officeName: "دفتر تست", name: "مدیر", login: "owner1", password });
    assert.equal(localSetup.status, 201);
    const localSetCookie = String(localSetup.headers["set-cookie"] || "");
    assert.ok(localSetCookie.includes("HttpOnly") && !localSetCookie.includes("; Secure"));
    console.log("PASS Direct loopback setup succeeds with non-Secure cookie on plain HTTP");

    const httpsLogin = await request(port, "POST", "/api/login", {
      Host: "office.example.com",
      Origin: "https://office.example.com",
      "X-Forwarded-Proto": "https",
      "X-Forwarded-For": "198.51.100.25"
    }, { login: "owner1", password });
    assert.equal(httpsLogin.status, 200);
    const httpsCookie = String(httpsLogin.headers["set-cookie"] || "");
    assert.ok(httpsCookie.includes("; Secure"), "HTTPS proxy login must set Secure cookie");
    const cookiePair = httpsCookie.split(";")[0];
    console.log("PASS HTTPS reverse-proxy login sets Secure session cookie");

    const spoofedPeerFail = async () => request(port, "POST", "/api/login", {
      Host: "office.example.com",
      Origin: "https://office.example.com",
      "X-Forwarded-Proto": "https",
      "X-Forwarded-For": "198.51.100.25, 203.0.113.77"
    }, { login: "owner1", password: "wrong-password-123" });
    const rFail = await spoofedPeerFail();
    assert.equal(rFail.status, 401);

    const logoutRes = await request(port, "POST", "/api/logout", {
      Host: "office.example.com",
      Origin: "https://office.example.com",
      "X-Forwarded-Proto": "https",
      "X-Forwarded-For": "198.51.100.25",
      Cookie: cookiePair,
      "X-CSRF-Token": httpsLogin.body.csrfToken
    });
    assert.equal(logoutRes.status, 200);
    assert.ok(String(logoutRes.headers["set-cookie"] || "").includes("; Secure"));
    console.log("PASS HTTPS reverse-proxy logout preserves Secure flag on cookie removal");
  } finally {
    child.kill("SIGTERM");
    await new Promise(resolve => child.once("exit", resolve));
    fs.rmSync(scratch, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exit(1);
});
