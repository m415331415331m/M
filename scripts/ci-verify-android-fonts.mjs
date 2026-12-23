import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

/**
 * Parses TrueType / OpenType SFNT headers and `name` table strings directly
 * from a binary font buffer so obfuscated AAPT2 paths like `res/oI.ttf` can
 * be identified by internal font metadata without relying on file names.
 */
export function parseSfntFontMetadata(buf) {
  const empty = {
    valid: false,
    sfntVersionHex: '',
    numTables: 0,
    hasNameTable: false,
    hasGlyphTable: false,
    fontFamily: '',
    fontSubfamily: '',
    sizeBytes: buf?.length ?? 0,
  };

  if (!Buffer.isBuffer(buf) || buf.length < 12) return empty;
  const sfntVersion = buf.readUInt32BE(0);
  const sfntVersionHex = `0x${sfntVersion.toString(16).padStart(8, '0')}`;
  const isTrueType = sfntVersion === 0x00010000 || sfntVersion === 0x74727565; // 'true'
  const isOpenTypeCff = sfntVersion === 0x4f54544f; // 'OTTO'
  if (!isTrueType && !isOpenTypeCff) return { ...empty, sfntVersionHex };

  const numTables = buf.readUInt16BE(4);
  if (numTables === 0 || buf.length < 12 + numTables * 16) {
    return { ...empty, sfntVersionHex, numTables };
  }

  let nameOffset = 0;
  let nameLength = 0;
  let hasGlyphTable = false;

  for (let i = 0; i < numTables; i++) {
    const recOffset = 12 + i * 16;
    const tag = buf.toString('ascii', recOffset, recOffset + 4);
    const offset = buf.readUInt32BE(recOffset + 8);
    const length = buf.readUInt32BE(recOffset + 12);
    if (offset + length > buf.length) continue;
    if (tag === 'name') {
      nameOffset = offset;
      nameLength = length;
    } else if (tag === 'glyf' || tag === 'CFF ' || tag === 'CFF2') {
      if (length > 0) hasGlyphTable = true;
    }
  }

  if (!nameOffset || nameLength < 6) {
    return {
      valid: false,
      sfntVersionHex,
      numTables,
      hasNameTable: false,
      hasGlyphTable,
      fontFamily: '',
      fontSubfamily: '',
      sizeBytes: buf.length,
    };
  }

  const count = buf.readUInt16BE(nameOffset + 2);
  const stringOffset = buf.readUInt16BE(nameOffset + 4);
  const storageStart = nameOffset + stringOffset;

  let fontFamily = '';
  let fontSubfamily = '';

  for (let i = 0; i < count; i++) {
    const nrOff = nameOffset + 6 + i * 12;
    if (nrOff + 12 > nameOffset + nameLength) break;
    const platformId = buf.readUInt16BE(nrOff);
    const nameId = buf.readUInt16BE(nrOff + 6);
    const strLen = buf.readUInt16BE(nrOff + 8);
    const strRel = buf.readUInt16BE(nrOff + 10);
    const absStart = storageStart + strRel;
    if (absStart + strLen > buf.length || strLen <= 0) continue;

    const rawSlice = buf.subarray(absStart, absStart + strLen);
    let decoded = '';
    if (platformId === 3 || platformId === 0) {
      if (rawSlice.length >= 2) {
        const swapped = Buffer.from(rawSlice);
        swapped.swap16();
        decoded = swapped.toString('utf16le').replace(/\0/g, '').trim();
      }
    } else {
      decoded = rawSlice.toString('latin1').replace(/\0/g, '').trim();
    }

    if ((nameId === 1 || nameId === 4 || nameId === 16) && decoded && !fontFamily) {
      fontFamily = decoded;
    } else if (nameId === 2 && decoded && !fontSubfamily) {
      fontSubfamily = decoded;
    }
  }

  return {
    valid: Boolean(hasGlyphTable && buf.length >= 256),
    sfntVersionHex,
    numTables,
    hasNameTable: true,
    hasGlyphTable,
    fontFamily,
    fontSubfamily,
    sizeBytes: buf.length,
  };
}

function readZipCentralDirectory(zipBuf) {
  const minPos = Math.max(0, zipBuf.length - 65557);
  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= minPos; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid ZIP/APK/AAB archive: End of Central Directory not found');
  }

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  const entries = [];

  let cursor = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > zipBuf.length || zipBuf.readUInt32LE(cursor) !== 0x02014b50) break;
    const compressionMethod = zipBuf.readUInt16LE(cursor + 10);
    const compressedSize = zipBuf.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuf.readUInt32LE(cursor + 24);
    const fileNameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(cursor + 42);
    const name = zipBuf.toString('utf8', cursor + 46, cursor + 46 + fileNameLen);

    entries.push({
      name,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    cursor += 46 + fileNameLen + extraLen + commentLen;
  }

  return entries;
}

function extractZipEntryData(zipBuf, entry) {
  const lh = entry.localHeaderOffset;
  if (lh + 30 > zipBuf.length || zipBuf.readUInt32LE(lh) !== 0x04034b50) {
    throw new Error(`Corrupt local header for ${entry.name}`);
  }
  const fnameLen = zipBuf.readUInt16LE(lh + 26);
  const extraLen = zipBuf.readUInt16LE(lh + 28);
  const dataStart = lh + 30 + fnameLen + extraLen;
  const compressedSlice = zipBuf.subarray(dataStart, dataStart + entry.compressedSize);

  if (entry.compressionMethod === 0) {
    return Buffer.from(compressedSlice);
  }
  if (entry.compressionMethod === 8) {
    return zlib.inflateRawSync(compressedSlice);
  }
  throw new Error(`Unsupported ZIP compression method ${entry.compressionMethod} for ${entry.name}`);
}

/**
 * Parses `aapt2 dump resources` output to map shortened paths (e.g. `res/oI.ttf`)
 * back to their original Android resource names (e.g. `raw/...ionicons`).
 */
export function parseAapt2ResourcePathMap(aapt2DumpOutput) {
  const map = new Map();
  const lines = String(aapt2DumpOutput || '').split(/\r?\n/);
  let currentResource = '';
  for (const line of lines) {
    const resMatch = line.match(/^\s*resource\s+0x[0-9a-f]+\s+(\S+)/i);
    if (resMatch) {
      currentResource = resMatch[1];
      continue;
    }
    const fileMatch = line.match(/\(file\)\s+(res\/\S+\.(?:ttf|otf))\b/i);
    if (fileMatch && currentResource) {
      map.set(fileMatch[1], currentResource);
    }
  }
  return map;
}

export function verifyAndroidArchiveFonts(options) {
  const { archivePath, requiredFamilies, aapt2Path } = options;
  const zipBuf = fs.readFileSync(archivePath);
  const entries = readZipCentralDirectory(zipBuf);

  let aapt2Map = new Map();
  if (aapt2Path && fs.existsSync(aapt2Path) && archivePath.endsWith('.apk')) {
    try {
      const dumpOut = execFileSync(aapt2Path, ['dump', 'resources', archivePath], {
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
      });
      aapt2Map = parseAapt2ResourcePathMap(dumpOut);
    } catch {
      // Non-fatal: binary SFNT header inspection still validates fonts accurately
    }
  }

  const fontEntries = entries.filter((e) => /\.(ttf|otf)$/i.test(e.name));
  const verifiedFonts = [];
  const corruptedFonts = [];

  for (const entry of fontEntries) {
    try {
      const data = extractZipEntryData(zipBuf, entry);
      const sfnt = parseSfntFontMetadata(data);
      const logicalResource = aapt2Map.get(entry.name) || entry.name;
      if (!sfnt.valid || !sfnt.hasGlyphTable) {
        corruptedFonts.push({
          archivePath: entry.name,
          reason: `Invalid SFNT font binary (version=${sfnt.sfntVersionHex || 'none'}, size=${data.length})`,
        });
        continue;
      }
      verifiedFonts.push({
        archivePath: entry.name,
        logicalResource,
        fontFamily: sfnt.fontFamily,
        fontSubfamily: sfnt.fontSubfamily,
        sizeBytes: data.length,
        hasGlyphTable: sfnt.hasGlyphTable,
      });
    } catch (err) {
      corruptedFonts.push({
        archivePath: entry.name,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const matchedFamilies = [];
  const missingFamilies = [];

  for (const reqFam of requiredFamilies) {
    const needle = reqFam.trim().toLowerCase();
    const matched = verifiedFonts.some(
      (f) =>
        f.fontFamily.toLowerCase().includes(needle) ||
        f.logicalResource.toLowerCase().includes(needle) ||
        f.archivePath.toLowerCase().includes(needle),
    );
    if (matched) matchedFamilies.push(reqFam);
    else missingFamilies.push(reqFam);
  }

  return {
    ok: missingFamilies.length === 0 && corruptedFonts.length === 0 && verifiedFonts.length > 0,
    archivePath,
    requiredFamilies,
    totalFontEntriesScanned: fontEntries.length,
    verifiedFonts,
    matchedFamilies,
    missingFamilies,
    corruptedFonts,
  };
}

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--') && i + 1 < argv.length) {
      args[argv[i].slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('ci-verify-android-fonts.mjs')) {
  const args = parseCliArgs(process.argv.slice(2));
  const apkPath = args['apk'];
  const aabPath = args['aab'];
  const aapt2Path = args['aapt2'];
  const reportPath = args['report'];
  const requiredFamilies = (args['families'] || 'Ionicons')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (!apkPath && !aabPath) {
    console.error('Usage: node scripts/ci-verify-android-fonts.mjs --apk <path> [--aab <path>] [--aapt2 <path>] [--families Ionicons] [--report out.json]');
    process.exit(1);
  }

  const results = [];
  if (apkPath) {
    results.push(verifyAndroidArchiveFonts({ archivePath: apkPath, requiredFamilies, aapt2Path }));
  }
  if (aabPath) {
    results.push(verifyAndroidArchiveFonts({ archivePath: aabPath, requiredFamilies }));
  }

  if (reportPath) {
    fs.writeFileSync(path.resolve(reportPath), JSON.stringify(results, null, 2), 'utf8');
  }

  for (const res of results) {
    console.log(
      `[FontVerify] ${res.archivePath}: scanned=${res.totalFontEntriesScanned}, valid=${res.verifiedFonts.length}, matched=[${res.matchedFamilies.join(', ')}], missing=[${res.missingFamilies.join(', ')}], corrupted=${res.corruptedFonts.length}`,
    );
    for (const vf of res.verifiedFonts) {
      console.log(`  - ${vf.archivePath} (${vf.logicalResource}) => family="${vf.fontFamily}", ${vf.sizeBytes} bytes`);
    }
  }

  if (results.some((r) => !r.ok)) {
    console.error('[FontVerify] ERROR: Required vector icon font binary verification failed!');
    process.exit(1);
  }
}
