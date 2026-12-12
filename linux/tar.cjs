"use strict";
const zlib = require("node:zlib");

function writeOctal(target, offset, length, value) {
  const octal = Math.max(0, Number(value)).toString(8).padStart(length - 1, "0");
  if (octal.length > length - 1) throw new Error(`Tar field overflow: ${value}`);
  target.write(octal + "\0", offset, "ascii");
}

function splitTarPath(relativePath) {
  const clean = String(relativePath).replace(/^\/+/, "");
  if (Buffer.byteLength(clean, "utf8") <= 100) return { name: clean, prefix: "" };
  const slash = clean.lastIndexOf("/", 155);
  if (slash > 0) {
    const prefix = clean.slice(0, slash), name = clean.slice(slash + 1);
    if (Buffer.byteLength(prefix, "utf8") <= 155 && Buffer.byteLength(name, "utf8") <= 100) return { name, prefix };
  }
  throw new Error(`Tar path too long for USTAR header: ${relativePath}`);
}

/** Create an uncompressed POSIX USTAR tar buffer for files/directories with explicit mode bits. */
function createTar(entries) {
  const chunks = [];
  const mtime = Math.floor(Date.now() / 1000);
  const seenDirs = new Set();

  function pushDir(dirPath) {
    const clean = dirPath.replace(/\/+$/, "");
    if (!clean || seenDirs.has(clean)) return;
    const parent = clean.includes("/") ? clean.slice(0, clean.lastIndexOf("/")) : "";
    if (parent) pushDir(parent);
    seenDirs.add(clean);
    chunks.push(headerBlock(clean + "/", 0o755, 0, "5"));
  }

  function headerBlock(entryName, mode, size, typeflag) {
    const header = Buffer.alloc(512, 0);
    const { name, prefix } = splitTarPath(entryName);
    header.write(name, 0, 100, "utf8");
    writeOctal(header, 100, 8, mode);
    writeOctal(header, 108, 8, 0);
    writeOctal(header, 116, 8, 0);
    writeOctal(header, 124, 12, size);
    writeOctal(header, 136, 12, mtime);
    header.fill(0x20, 148, 156);
    header.write(typeflag, 156, 1, "ascii");
    header.write("ustar\0", 257, 6, "ascii");
    header.write("00", 263, 2, "ascii");
    header.write("root", 265, 32, "ascii");
    header.write("root", 297, 32, "ascii");
    if (prefix) header.write(prefix, 345, 155, "utf8");
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += header[i];
    const chk = sum.toString(8).padStart(6, "0");
    header.write(chk + "\0 ", 148, 8, "ascii");
    return header;
  }

  for (const entry of entries) {
    const rel = String(entry.path).replace(/^\/+/, "");
    const dir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
    if (dir) pushDir(dir);
    const bytes = Buffer.isBuffer(entry.bytes) ? entry.bytes : Buffer.from(entry.bytes);
    const mode = entry.mode ?? 0o644;
    chunks.push(headerBlock(rel, mode, bytes.length, "0"), bytes);
    const rem = bytes.length % 512;
    if (rem) chunks.push(Buffer.alloc(512 - rem, 0));
  }
  chunks.push(Buffer.alloc(1024, 0));
  return Buffer.concat(chunks);
}

/** Create a gzipped USTAR archive buffer cleanly on any host OS. */
function createTarGz(entries) {
  return zlib.gzipSync(createTar(entries), { level: 6 });
}

module.exports = { createTar, createTarGz };
