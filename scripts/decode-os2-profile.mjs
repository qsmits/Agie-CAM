#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

function cString(buf, offset, length) {
  const end = offset + length;
  const zero = buf.indexOf(0, offset);
  const actualEnd = zero >= offset && zero < end ? zero : end;
  return buf.toString('latin1', offset, actualEnd);
}

function readU16(buf, offset) {
  return buf.readUInt16LE(offset);
}

function readU32(buf, offset) {
  return buf.readUInt32LE(offset);
}

export function decodeOs2Profile(buf) {
  if (buf.length < 24) throw new Error('file is too small to be an OS/2 profile');

  const signature = readU32(buf, 0);
  if (signature !== 0xffffffff) {
    throw new Error(`unexpected OS/2 profile signature 0x${signature.toString(16)}`);
  }

  const firstAppOffset = readU32(buf, 4);
  const declaredSize = readU32(buf, 8);
  const applications = [];

  let appOffset = firstAppOffset;
  const seenApps = new Set();
  while (appOffset !== 0) {
    if (appOffset < 0 || appOffset + 20 > buf.length) {
      throw new Error(`application record offset ${appOffset} is outside the file`);
    }
    if (seenApps.has(appOffset)) {
      throw new Error(`application record loop at offset ${appOffset}`);
    }
    seenApps.add(appOffset);

    const nextAppOffset = readU32(buf, appOffset);
    const firstKeyOffset = readU32(buf, appOffset + 4);
    const nameLength = readU16(buf, appOffset + 12);
    const nameOffset = readU32(buf, appOffset + 16);
    const name = cString(buf, nameOffset, nameLength);

    const keys = [];
    let keyOffset = firstKeyOffset;
    const seenKeys = new Set();
    while (keyOffset !== 0) {
      if (keyOffset < 0 || keyOffset + 24 > buf.length) {
        throw new Error(`key record offset ${keyOffset} is outside the file`);
      }
      if (seenKeys.has(keyOffset)) {
        throw new Error(`key record loop at offset ${keyOffset}`);
      }
      seenKeys.add(keyOffset);

      const nextKeyOffset = readU32(buf, keyOffset);
      const keyLength = readU16(buf, keyOffset + 8);
      const keyNameOffset = readU32(buf, keyOffset + 12);
      const valueLength = readU16(buf, keyOffset + 16);
      const valueOffset = readU32(buf, keyOffset + 20);

      keys.push({
        name: cString(buf, keyNameOffset, keyLength),
        value: cString(buf, valueOffset, valueLength),
        valueLength,
      });

      keyOffset = nextKeyOffset;
    }

    applications.push({ name, keys });
    appOffset = nextAppOffset;
  }

  return { declaredSize, applications };
}

function main() {
  const [, , path] = process.argv;
  if (!path || path === '-h' || path === '--help') {
    console.error('usage: node scripts/decode-os2-profile.mjs /path/to/MACHINES.INI');
    process.exit(path ? 0 : 2);
  }

  const profile = decodeOs2Profile(readFileSync(path));
  console.log(JSON.stringify(profile, null, 2));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
