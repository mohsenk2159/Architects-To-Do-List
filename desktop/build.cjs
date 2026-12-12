"use strict";
// Allowlist-only packaging. This script never reads an office data directory.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto"), zlib = require("node:zlib"), cp = require("node:child_process"), assert = require("node:assert/strict");
const source = path.resolve(__dirname, ".."), workspace = path.resolve(source, "../.."), pkg = require(path.join(source, "package.json"));
const aboutRelease=require("../about-integrity.cjs").verifyAbout(source);
assert.ok(aboutRelease.valid, "Verify/sign the About files before creating a release");
const product = "Architect’s To-Do List", slug = "Architects-To-Do-List", options = process.argv.slice(2);
function argument(name, fallback) { const index = options.indexOf(name); return index < 0 ? fallback : options[index + 1]; }
for (let i = 0; i < options.length; i += 2) assert.ok(["--output", "--node", "--version", "--variant"].includes(options[i]) && options[i + 1], "Unknown build argument");
const version = argument("--version", pkg.version), variant = argument("--variant", "preview");
assert.match(version, /^\d+\.\d+\.\d+$/); assert.match(variant, /^[a-z0-9-]+$/);
const node = path.resolve(argument("--node", process.execPath)), output = path.resolve(argument("--output", path.join(source, "releases", "windows-x64")));
assert.ok(!fs.existsSync(output), "Use a fresh build output folder; existing releases are never overwritten");
const buildParent = path.join(workspace, "work", "desktop-build"); fs.mkdirSync(buildParent, {recursive: true});
const build = fs.mkdtempSync(path.join(buildParent, "build-"));
const csc = path.join(process.env.WINDIR || "C:/Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
assert.ok(fs.existsSync(csc), "Windows .NET Framework compiler required");
const runtime = JSON.parse(cp.execFileSync(node, ["-p", "JSON.stringify({version:process.version,architecture:process.arch,platform:process.platform})"], {encoding: "utf8", windowsHide: true}));
assert.ok(/^v24\./.test(runtime.version) && runtime.architecture === "x64" && runtime.platform === "win32", "Node 24 Windows x64 required");
const licenses = path.join(__dirname, "licenses");
assert.ok(fs.readFileSync(path.join(licenses, "Node-LICENSE.txt"), "utf8").includes("Node.js is licensed for use as follows:"));
assert.equal(JSON.parse(fs.readFileSync(path.join(licenses, "sources.json"), "utf8")).nodeVersion, runtime.version, "Runtime license version mismatch");
const icon = path.join(build, "app.ico");
const iconGenerator = path.join(build, "CreateIcon.exe");
cp.execFileSync(csc, ["/nologo", "/target:exe", "/platform:x64", "/out:" + iconGenerator, "/r:System.Drawing.dll", path.join(__dirname, "CreateIcon.cs")], {windowsHide: true, stdio: "pipe"});
cp.execFileSync(iconGenerator, [icon], {windowsHide: true, stdio: "pipe"});
const references = ["System.Windows.Forms.dll", "System.Drawing.dll", "System.Web.Extensions.dll", "System.IO.Compression.dll", "System.IO.Compression.FileSystem.dll"].map(value => "/r:" + value);
function compile(name, files, entry, resources = []) {
  const destination = path.join(build, name);
  const args = ["/nologo", "/target:winexe", "/platform:x64", "/optimize+", "/utf8output", "/out:" + destination, "/win32icon:" + icon, "/win32manifest:" + path.join(__dirname, "app.manifest"), ...references];
  if (entry) args.push("/main:" + entry);
  for (const [file, resourceName] of resources) args.push("/resource:" + file + "," + resourceName);
  args.push(...files.map(file => path.join(__dirname, file)));
  try { cp.execFileSync(csc, args, {windowsHide: true, encoding: "utf8", stdio: "pipe"}); } catch (error) { throw Error("Compile failed: " + (error.stdout || "") + (error.stderr || error.message)); }
  return destination;
}
const launcher = compile("OfficeWorkspace.exe", ["Launcher.cs"]), uninstaller = compile("Uninstall.exe", ["Setup.cs", "Uninstall.cs"], "OfficeWorkspace.UninstallProgram");
const files = new Map();
function add(relative, file) {
  assert.ok(!files.has(relative));
  // Preserve the complete verified About snapshot even if source files change
  // while the installer compiler is working. Never mix files and signatures.
  const signed=relative==="app/about.signature.json"?aboutRelease.manifestBytes:relative.startsWith("app/")?aboutRelease.files.get(relative.slice(4)):undefined;
  if(signed) { files.set(relative,signed); return; }
  assert.ok(fs.lstatSync(file).isFile() && !fs.lstatSync(file).isSymbolicLink()); files.set(relative, fs.readFileSync(file));
}
add("OfficeWorkspace.exe", launcher); add("Uninstall.exe", uninstaller); add("runtime/node.exe", node);
for (const name of ["server.cjs", "storage.cjs", "file-policy.cjs", "login-rate.cjs", "auth-events.cjs", "reliability.cjs", "documents.cjs", "operations.cjs", "design-review.cjs", "chat.cjs", "work-orders.cjs", "about-integrity.cjs", "about.signature.json"]) add("app/" + name, path.join(source, name));
add("app/desktop-entry.cjs", path.join(__dirname, "desktop-entry.cjs"));
files.set("app/package.json", Buffer.from(JSON.stringify({name: "office-workspace-runtime", version, private: true, engines: pkg.engines}, null, 2) + "\n"));
const css = ["styles", "upgrade", "security", "meeting-files", "document-versions", "profile", "operations", "login-motion", "about", "chat", "work-orders"];
const js = ["core", "catalog", "experience", "login-motion"];
const modules = ["work", "people", "finance", "security", "workspace-v14", "profile", "chat", "work-orders", "document-versions", "access-control", "my-day", "resilience", "project-privacy", "operations", "design-review", "about"];
for (const relative of ["workspace.html", ...css.map(name => name + ".css"), ...js.map(name => name + ".js"), ...modules.map(name => "modules/" + name + ".js"), "assets/creator-logo.png", "fonts/vazir/LICENSE.txt", ...["Vazir", "Vazir-Medium", "Vazir-Bold"].flatMap(name => [name + ".woff2", name + ".woff"]).map(name => "fonts/vazir/" + name)]) add("app/ui/" + relative, path.join(source, "ui", relative));
for (const name of ["Node-LICENSE.txt", "Apache-2.0.txt", "sources.json"]) add("licenses/" + name, path.join(licenses, name));
files.set("licenses/THIRD-PARTY-NOTICES.txt", Buffer.from("Architect’s To-Do List — third-party notices\n\nNode.js " + runtime.version + ": full runtime and dependency notices in Node-LICENSE.txt.\nVazir v16.1.0: notice at app/ui/fonts/vazir/LICENSE.txt; Apache-2.0.txt includes the full referenced Apache license.\nNo npm development dependencies or office data are distributed in this runtime package.\n"));
const hash = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const entries = [...files.entries()].sort(([a], [b]) => a.localeCompare(b));
const inventory = entries.map(([name, bytes]) => ({path: name, size: bytes.length, sha256: hash(bytes)}));
assert.ok(!inventory.some(item => /(?:^|\/)(?:state\.json|office\.db|setup-status\.json|local\.key|writer\.lock|node_modules|backups|files)(?:\/|$)/i.test(item.path)));
assert.ok(!inventory.some(item => /(?:private|passphrase|about-author)/i.test(item.path)), "Publisher secrets and author tools must never be distributed");
const releaseId = version + "-" + hash(Buffer.from(JSON.stringify(inventory))).slice(0, 12);
const manifest = {format: "office-workspace-windows-release", manifestVersion: 1, version, releaseId, product: {name: product, publisher: "Mohsen Karami"}, runtime: {version: runtime.version, architecture: runtime.architecture}, files: inventory};
const manifestFile = path.join(build, "release-manifest.json"); fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + "\n");
let crcTable; function crc32(bytes) { if (!crcTable) crcTable = Array.from({length: 256}, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; }); let c = 0xffffffff; for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zip(items, destination) {
  const parts = [], central = []; let offset = 0;
  for (const [name, bytes] of items) {
    const text = Buffer.from(name), compressed = zlib.deflateRawSync(bytes, {level: 6}), crc = crc32(bytes), header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4); header.writeUInt16LE(8, 8); header.writeUInt16LE(0x21, 12); header.writeUInt32LE(crc, 14); header.writeUInt32LE(compressed.length, 18); header.writeUInt32LE(bytes.length, 22); header.writeUInt16LE(text.length, 26); parts.push(header, text, compressed);
    const record = Buffer.alloc(46); record.writeUInt32LE(0x02014b50); record.writeUInt16LE(20, 4); record.writeUInt16LE(20, 6); record.writeUInt16LE(8, 10); record.writeUInt16LE(0x21, 14); record.writeUInt32LE(crc, 16); record.writeUInt32LE(compressed.length, 20); record.writeUInt32LE(bytes.length, 24); record.writeUInt16LE(text.length, 28); record.writeUInt32LE(offset, 42); central.push(record, text); offset += header.length + text.length + compressed.length;
  }
  const index = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(items.length, 8); end.writeUInt16LE(items.length, 10); end.writeUInt32LE(index.length, 12); end.writeUInt32LE(offset, 16); fs.writeFileSync(destination, Buffer.concat([...parts, index, end]));
}
const payload = path.join(build, "payload.zip"); zip(entries, payload);
const setup = compile(slug + "-Setup-" + version + "-" + variant + "-x64.exe", ["Setup.cs", "Uninstall.cs"], "OfficeWorkspace.SetupProgram", [[payload, "payload.zip"], [manifestFile, "release-manifest.json"]]);
fs.mkdirSync(output, {recursive: true});
for (const file of [setup, launcher, uninstaller, manifestFile, icon]) fs.copyFileSync(file, path.join(output, path.basename(file)), fs.constants.COPYFILE_EXCL);
const result = {product, version, releaseId, variant, setup: path.join(output, path.basename(setup)), bytes: fs.statSync(setup).size, sha256: hash(fs.readFileSync(setup)), runtime, payloadFiles: files.size, bundledOfficeData: false, signed: false, builtAt: new Date().toISOString(), buildDirectory: build};
fs.writeFileSync(path.join(output, "build.json"), JSON.stringify(result, null, 2) + "\n");
fs.writeFileSync(path.join(output, "SHA256SUMS.txt"), result.sha256 + "  " + path.basename(setup) + "\n");
console.log(JSON.stringify(result, null, 2));
