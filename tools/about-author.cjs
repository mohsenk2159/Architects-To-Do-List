"use strict";
// Offline publisher tool. This file is intentionally excluded from installers.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const root = path.resolve(__dirname, ".."), integrity = require("../about-integrity.cjs");
const [command, ...options] = process.argv.slice(2);
function argumentsFor(allowed) {
  const values = {};
  if (options.length % 2) throw Error("Options require values");
  for (let index = 0; index < options.length; index += 2) {
    if (!allowed.includes(options[index]) || Object.hasOwn(values, options[index]) || !options[index + 1]) throw Error("Unknown or repeated option");
    values[options[index]] = path.resolve(options[index + 1]);
  }
  return values;
}
try {
  if (command === "verify") {
    argumentsFor([]);
    if (!integrity.verifyAbout(root).valid) throw Error("About verification failed. Restore or sign the About files; office data and other features remain available.");
    console.log("About signature and all protected files are valid.");
  } else if (command === "sign") {
    const args = argumentsFor(["--key", "--passphrase-file"]);
    if (!args["--key"] || !args["--passphrase-file"]) throw Error("Both --key and --passphrase-file are required");
    for (const name of ["--key", "--passphrase-file"]) {
      const file = fs.realpathSync(args[name]), relative = path.relative(root, file);
      if (!relative.startsWith(".." + path.sep) && !path.isAbsolute(relative)) throw Error("Private key material must be kept outside the application directory");
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size > (name === "--key" ? 16384 : 512)) throw Error("Invalid key file");
    }
    const passphrase = fs.readFileSync(args["--passphrase-file"], "utf8").trim();
    if (!passphrase) throw Error("A key passphrase is required");
    const privateKey = crypto.createPrivateKey({key: fs.readFileSync(args["--key"]), passphrase});
    const envelope = integrity.createManifest(root, privateKey);
    const destination = path.join(root, integrity.MANIFEST_FILE), temporary = destination + "." + crypto.randomUUID() + ".tmp";
    try {
      fs.writeFileSync(temporary, JSON.stringify(envelope, null, 2) + "\n", {flag: "wx"});
      fs.renameSync(temporary, destination);
    } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
    if (!integrity.verifyAbout(root).valid) throw Error("About files changed while signing; sign the stable files again");
    console.log("About files signed successfully. No office data was read or changed.");
  } else throw Error("Usage: node tools/about-author.cjs verify | sign --key <private.pem> --passphrase-file <passphrase.txt>");
} catch (error) {
  // OpenSSL diagnostics can include private material in future implementations;
  // do not log key objects, passphrases, or error stacks.
  console.error(error.code?.startsWith("ERR_OSSL") || error.code === "ERR_CRYPTO_INVALID_KEY_OBJECT_TYPE" ? "Could not open the private key. Check its file and passphrase." : error.message);
  process.exitCode = 1;
}
