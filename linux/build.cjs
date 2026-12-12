"use strict";
// Allowlist-only Linux x64 server bundle builder. Never reads or packages office data.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const cp = require("node:child_process");
const assert = require("node:assert/strict");
const { createTarGz } = require("./tar.cjs");

const source = path.resolve(__dirname, "..");
const workspace = path.resolve(source, "../..");
const pkg = require(path.join(source, "package.json"));
const aboutRelease = require("../about-integrity.cjs").verifyAbout(source);
assert.ok(aboutRelease.valid, "Verify/sign the About files before creating a release");

const product = "Architect\u2019s To-Do List";
const slug = "Architects-To-Do-List";
const options = process.argv.slice(2);
function argument(name, fallback) {
  const index = options.indexOf(name);
  return index < 0 ? fallback : options[index + 1];
}
for (let i = 0; i < options.length; i += 2) {
  assert.ok(["--output", "--node", "--version", "--variant", "--wsl-distro"].includes(options[i]) && options[i + 1], "Unknown build argument");
}

const version = argument("--version", pkg.version);
const variant = argument("--variant", "linux");
const wslDistro = argument("--wsl-distro", "Ubuntu");
assert.match(version, /^\d+\.\d+\.\d+$/);
assert.match(variant, /^[a-z0-9-]+$/);

const defaultNode = process.platform === "linux"
  ? process.execPath
  : path.join(workspace, "work", "node-linux-x64", "node");
const node = path.resolve(argument("--node", defaultNode));
const output = path.resolve(argument("--output", path.join(source, "releases", "linux-x64")));
assert.ok(!fs.existsSync(output), "Use a fresh build output folder; existing releases are never overwritten");
assert.ok(fs.existsSync(node) && fs.lstatSync(node).isFile(), `Linux x64 Node.js binary not found: ${node}`);

// Verify ELF64 x86-64 binary header before invoking runtime probe.
const elfHeader = Buffer.alloc(20);
{
  const fd = fs.openSync(node, "r");
  try {
    assert.equal(fs.readSync(fd, elfHeader, 0, 20, 0), 20);
  } finally {
    fs.closeSync(fd);
  }
}
assert.equal(elfHeader.subarray(0, 4).toString("hex"), "7f454c46", "Bundled Linux runtime must be an ELF executable");
assert.equal(elfHeader[4], 2, "Bundled Linux runtime must be 64-bit ELF");
assert.equal(elfHeader.readUInt16LE(18), 0x3e, "Bundled Linux runtime must be x86-64");

function toWslPath(winPath) {
  const resolved = path.resolve(winPath);
  const match = /^([A-Za-z]):\\(.*)$/.exec(resolved);
  assert.ok(match, `Cannot convert Windows path for WSL execution: ${winPath}`);
  return `/mnt/${match[1].toLowerCase()}/${match[2].replace(/\\/g, "/")}`;
}

let runtime;
if (process.platform === "linux") {
  runtime = JSON.parse(cp.execFileSync(node, ["-p", "JSON.stringify({version:process.version,architecture:process.arch,platform:process.platform})"], { encoding: "utf8" }));
} else {
  const linuxNode = toWslPath(node);
  cp.execFileSync("wsl.exe", ["-d", wslDistro, "--exec", "chmod", "755", linuxNode], { encoding: "utf8", stdio: "pipe" });
  runtime = JSON.parse(cp.execFileSync("wsl.exe", ["-d", wslDistro, "--exec", linuxNode, "-p", "JSON.stringify({version:process.version,architecture:process.arch,platform:process.platform})"], { encoding: "utf8", stdio: "pipe" }));
}
assert.ok(/^v24\./.test(runtime.version) && runtime.architecture === "x64" && runtime.platform === "linux", "Node 24 Linux x64 required");

const licenses = path.join(source, "desktop", "licenses");
assert.ok(fs.readFileSync(path.join(licenses, "Node-LICENSE.txt"), "utf8").includes("Node.js is licensed for use as follows:"));
assert.equal(JSON.parse(fs.readFileSync(path.join(licenses, "sources.json"), "utf8")).nodeVersion, runtime.version, "Runtime license version mismatch");

const buildParent = path.join(workspace, "work", "linux-build");
fs.mkdirSync(buildParent, { recursive: true });
const build = fs.mkdtempSync(path.join(buildParent, "build-"));

const files = new Map();
function add(relative, filePath, executable = false, normalizeLf = false) {
  assert.ok(!files.has(relative), `Duplicate release entry: ${relative}`);
  const signed = relative === "app/about.signature.json"
    ? aboutRelease.manifestBytes
    : relative.startsWith("app/")
      ? aboutRelease.files.get(relative.slice(4))
      : undefined;
  if (signed) {
    files.set(relative, { bytes: signed, executable: false });
    return;
  }
  assert.ok(fs.lstatSync(filePath).isFile() && !fs.lstatSync(filePath).isSymbolicLink());
  let bytes = fs.readFileSync(filePath);
  if (normalizeLf) {
    bytes = Buffer.from(bytes.toString("utf8").replace(/\r\n/g, "\n"), "utf8");
  }
  files.set(relative, { bytes, executable });
}

add("runtime/node", node, true);
add("install.sh", path.join(__dirname, "install.sh"), true, true);
add("uninstall.sh", path.join(__dirname, "uninstall.sh"), true, true);
add("bin/archoffice", path.join(__dirname, "archoffice"), true, true);
add("bin/atd", path.join(__dirname, "atd"), true, true);
add("bin/uninstall", path.join(__dirname, "uninstall.sh"), true, true);
add("bin/archoffice-installer.cjs", path.join(__dirname, "installer.cjs"), true, true);
add("bin/atd-console.cjs", path.join(__dirname, "atd-console.cjs"), false, true);
add("bin/tar.cjs", path.join(__dirname, "tar.cjs"), false, true);

for (const name of ["server.cjs", "storage.cjs", "file-policy.cjs", "login-rate.cjs", "auth-events.cjs", "reliability.cjs", "documents.cjs", "operations.cjs", "design-review.cjs", "chat.cjs", "work-orders.cjs", "about-integrity.cjs", "about.signature.json"]) {
  add("app/" + name, path.join(source, name));
}
add("app/desktop-entry.cjs", path.join(source, "desktop", "desktop-entry.cjs"));
files.set("app/package.json", {
  bytes: Buffer.from(JSON.stringify({ name: "office-workspace-runtime", version, private: true, engines: pkg.engines }, null, 2) + "\n"),
  executable: false
});

const css = ["styles", "upgrade", "security", "meeting-files", "document-versions", "profile", "operations", "login-motion", "about", "chat", "work-orders"];
const js = ["core", "catalog", "experience", "login-motion"];
const modules = ["work", "people", "finance", "security", "workspace-v14", "profile", "chat", "work-orders", "document-versions", "access-control", "my-day", "resilience", "project-privacy", "operations", "design-review", "about"];
for (const relative of [
  "workspace.html",
  ...css.map(name => name + ".css"),
  ...js.map(name => name + ".js"),
  ...modules.map(name => "modules/" + name + ".js"),
  "assets/creator-logo.png",
  "fonts/vazir/LICENSE.txt",
  ...["Vazir", "Vazir-Medium", "Vazir-Bold"].flatMap(name => [name + ".woff2", name + ".woff"]).map(name => "fonts/vazir/" + name)
]) {
  add("app/ui/" + relative, path.join(source, "ui", relative));
}

for (const name of ["Node-LICENSE.txt", "Apache-2.0.txt"]) {
  add("licenses/" + name, path.join(licenses, name));
}
const linuxSourcesFile = path.join(build, "sources.json");
fs.writeFileSync(linuxSourcesFile, JSON.stringify({
  ...JSON.parse(fs.readFileSync(path.join(licenses, "sources.json"), "utf8")),
  platform: "linux-x64",
  runtimeSource: "Official Node.js v24.20.0 Linux x64 binary verified against OpenJS SHASUMS256"
}, null, 2) + "\n");
add("licenses/sources.json", linuxSourcesFile);
files.set("licenses/THIRD-PARTY-NOTICES.txt", {
  bytes: Buffer.from(`Architect\u2019s To-Do List \u2014 third-party notices\n\nNode.js ${runtime.version} (linux-x64): full runtime and dependency notices in Node-LICENSE.txt.\nVazir v16.1.0: notice at app/ui/fonts/vazir/LICENSE.txt; Apache-2.0.txt includes the full referenced Apache license.\nNo npm development dependencies or office data are distributed in this runtime package.\n`),
  executable: false
});

const hash = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const sortedEntries = [...files.entries()].sort(([a], [b]) => a.localeCompare(b));
const inventory = sortedEntries.map(([name, item]) => ({
  path: name,
  size: item.bytes.length,
  sha256: hash(item.bytes),
  ...(item.executable ? { executable: true } : {})
}));

assert.ok(!inventory.some(item => /(?:^|\/)(?:state\.json|office\.db|setup-status\.json|local\.key|writer\.lock|node_modules|backups|files)(?:\/|$)/i.test(item.path)));
assert.ok(!inventory.some(item => /(?:private|passphrase|about-author)/i.test(item.path)), "Publisher secrets and author tools must never be distributed");

const releaseId = version + "-" + hash(Buffer.from(JSON.stringify(inventory))).slice(0, 12);
const manifest = {
  format: "office-workspace-linux-release",
  manifestVersion: 1,
  version,
  releaseId,
  product: { name: product, publisher: "Mohsen Karami" },
  runtime: { version: runtime.version, architecture: runtime.architecture, platform: runtime.platform },
  files: inventory
};
const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + "\n", "utf8");

const tarEntries = [
  ...sortedEntries.map(([name, item]) => ({
    path: name,
    bytes: item.bytes,
    mode: item.executable ? 0o755 : 0o644
  })),
  { path: "release-manifest.json", bytes: manifestBytes, mode: 0o644 }
];
const archiveBytes = createTarGz(tarEntries);

const archiveName = `${slug}-${version}-${variant}-x64.tar.gz`;
const runName = `${slug}-Setup-${version}-${variant}-x64.run`;

const stubScript = [
  "#!/usr/bin/env sh",
  "set -eu",
  'OS="$(uname -s 2>/dev/null || echo unknown)"',
  'ARCH="$(uname -m 2>/dev/null || echo unknown)"',
  'if [ "$OS" != "Linux" ]; then',
  '  echo "Error: Architect\'s To-Do List Linux installer requires Linux (detected: $OS)." >&2',
  "  exit 1",
  "fi",
  'case "$ARCH" in',
  "  x86_64|amd64) ;;",
  "  *)",
  '    echo "Error: Unsupported CPU architecture ($ARCH). Linux x86_64 is required." >&2',
  "    exit 1",
  "    ;;",
  "esac",
  'TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/archoffice-setup.XXXXXX")"',
  'cleanup() { rm -rf "$TMP_DIR"; }',
  "trap cleanup EXIT INT TERM",
  'ARCHIVE_LINE="$(awk \'/^__ARCHIVE_BELOW__$/{print NR + 1; exit 0;}\' "$0")"',
  'if [ -z "$ARCHIVE_LINE" ]; then',
  '  echo "Error: Self-extracting archive marker missing." >&2',
  "  exit 1",
  "fi",
  'tail -n +"$ARCHIVE_LINE" "$0" | gzip -dc | tar -xf - -C "$TMP_DIR"',
  '"$TMP_DIR/runtime/node" "$TMP_DIR/bin/archoffice-installer.cjs" install --package-dir "$TMP_DIR" "$@"',
  "exit 0",
  "__ARCHIVE_BELOW__",
  ""
].join("\n");

const runBytes = Buffer.concat([Buffer.from(stubScript, "utf8"), archiveBytes]);

fs.mkdirSync(output, { recursive: true });
const archiveOut = path.join(output, archiveName);
const runOut = path.join(output, runName);
const manifestOut = path.join(output, "release-manifest.json");
fs.writeFileSync(archiveOut, archiveBytes);
fs.writeFileSync(runOut, runBytes, { mode: 0o755 });
fs.writeFileSync(manifestOut, manifestBytes);

const runSha = hash(runBytes);
const archiveSha = hash(archiveBytes);
const buildInfo = {
  product,
  version,
  releaseId,
  variant,
  installerRunFile: runName,
  installerRun: runOut,
  installerRunBytes: runBytes.length,
  installerRunSha256: runSha,
  archiveFile: archiveName,
  archiveTarGz: archiveOut,
  archiveBytes: archiveBytes.length,
  archiveSha256: archiveSha,
  runtime,
  payloadFiles: files.size,
  bundledOfficeData: false,
  signed: false,
  builtAt: new Date().toISOString(),
  buildDirectory: build
};
fs.writeFileSync(path.join(output, "build.json"), JSON.stringify(buildInfo, null, 2) + "\n");
fs.writeFileSync(path.join(output, "SHA256SUMS.txt"), `${runSha}  ${runName}\n${archiveSha}  ${archiveName}\n`);
console.log(JSON.stringify(buildInfo, null, 2));
