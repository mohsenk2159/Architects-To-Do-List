"use strict";
// This trust anchor authenticates only the developer's About assets. It never
// gates startup, authentication, office records, backups, or business features.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const PUBLIC_KEY = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA6P6LcDiq3RhZ99tZ5Ab1vgCmq1bUSf8I4jjWcUjNPAM=\n-----END PUBLIC KEY-----\n";
const MANIFEST_FILE = "about.signature.json";
const FORMAT = "architects-todo-about-v1";
const PROTECTED_FILES = Object.freeze(["ui/modules/about.js", "ui/about.css", "ui/assets/creator-logo.png"]);
const limits = Object.freeze({"ui/modules/about.js": 256 * 1024, "ui/about.css": 256 * 1024, "ui/assets/creator-logo.png": 5 * 1024 * 1024});

function readBounded(root, relative, limit) {
  const base = fs.realpathSync(root);
  let file = base;
  for (const segment of relative.split("/")) {
    if (!segment || segment === "." || segment === "..") throw Error("Invalid asset path");
    file = path.join(file, segment);
    if (fs.lstatSync(file).isSymbolicLink()) throw Error("Linked assets are not accepted");
  }
  const descriptor = fs.openSync(file, "r");
  try {
    const stat = fs.fstatSync(descriptor);
    if (!stat.isFile() || stat.size < 1 || stat.size > limit) throw Error("Invalid asset size");
    const bytes = Buffer.alloc(stat.size + 1);
    let length = 0, count;
    while (length < bytes.length && (count = fs.readSync(descriptor, bytes, length, bytes.length - length, null))) length += count;
    if (length !== stat.size) throw Error("Asset changed during read");
    return bytes.subarray(0, length);
  } finally { fs.closeSync(descriptor); }
}

function readAssets(root) {
  return new Map(PROTECTED_FILES.map(relative => [relative, readBounded(root, relative, limits[relative])]));
}
const hash = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
function createManifest(root, privateKey) {
  const key = crypto.createPublicKey(privateKey);
  const trusted = crypto.createPublicKey(PUBLIC_KEY);
  if (key.asymmetricKeyType !== "ed25519" || !key.export({type: "spki", format: "der"}).equals(trusted.export({type: "spki", format: "der"}))) throw Error("This key does not belong to the About publisher");
  const files = readAssets(root);
  const payload = Buffer.from(JSON.stringify({format: FORMAT, createdAt: new Date().toISOString(), files: [...files].map(([name, bytes]) => ({path: name, size: bytes.length, sha256: hash(bytes)}))}));
  return {version: 1, payload: payload.toString("base64"), signature: crypto.sign(null, payload, privateKey).toString("base64")};
}

function verifyAbout(root = __dirname) {
  try {
    const manifestBytes = readBounded(root, MANIFEST_FILE, 16 * 1024);
    const envelope = JSON.parse(manifestBytes.toString("utf8"));
    if (envelope?.version !== 1 || typeof envelope.payload !== "string" || typeof envelope.signature !== "string") throw Error("Invalid envelope");
    const payload = Buffer.from(envelope.payload, "base64"), signature = Buffer.from(envelope.signature, "base64");
    if (payload.toString("base64") !== envelope.payload || signature.toString("base64") !== envelope.signature || signature.length !== 64 || !crypto.verify(null, payload, PUBLIC_KEY, signature)) throw Error("Invalid signature");
    const manifest = JSON.parse(payload.toString("utf8"));
    if (manifest?.format !== FORMAT || !Array.isArray(manifest.files) || manifest.files.length !== PROTECTED_FILES.length) throw Error("Invalid manifest");
    const files = readAssets(root);
    for (const [index, relative] of PROTECTED_FILES.entries()) {
      const entry = manifest.files[index], bytes = files.get(relative);
      if (entry?.path !== relative || entry.size !== bytes.length || entry.sha256 !== hash(bytes)) throw Error("Changed About asset");
    }
    // Callers must serve these buffers, not read the paths again after checking.
    return {valid: true, files, manifestBytes};
  } catch { return {valid: false, code: "ABOUT_INTEGRITY_INVALID"}; }
}

const WARNING_SCRIPT = Buffer.from(`"use strict";\n// ABOUT_INTEGRITY_INVALID\n(() => { const A = window.AO; if (!A) return; A.views.about = () => A.heading(A.l("درباره توسعه‌دهنده", "About the Developer"), "") + '<section class="panel" role="alert"><p>' + A.esc(A.l("اصالت فایل‌های درباره توسعه‌دهنده تأیید نشد. برای بازیابی این بخش، نسخهٔ اصلی امضاشده را از توسعه‌دهنده دریافت کنید. سایر بخش‌های برنامه در دسترس هستند.", "The developer About files could not be authenticated. Restore the original signed files from the developer. All other application features remain available.")) + '</p></section>'; })();\n`);
const PLACEHOLDER_LOGO = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><rect width="160" height="160" rx="16" fill="#f1f4f5"/><path d="M80 35 132 125H28Z" fill="none" stroke="#7c6337" stroke-width="6"/><path d="M80 65v28m0 14v5" stroke="#7c6337" stroke-width="6"/></svg>');

module.exports = {PUBLIC_KEY, MANIFEST_FILE, PROTECTED_FILES, verifyAbout, createManifest, WARNING_SCRIPT, PLACEHOLDER_LOGO};
