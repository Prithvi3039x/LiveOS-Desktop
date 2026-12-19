const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, "/"), "utf8");
    const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, "utf8");
    const compressedBuf = zlib.deflateRawSync(rawBuf);
    const checksum = crc32(rawBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // local file header signature
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0, 6); // flags
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0x5901, 12); // mod date
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressedBuf.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    localParts.push(localHeader, nameBuf, compressedBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // central dir signature
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0, 8); // flags
    centralHeader.writeUInt16LE(8, 10); // deflate
    centralHeader.writeUInt16LE(0, 12); // mod time
    centralHeader.writeUInt16LE(0x5901, 14); // mod date
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressedBuf.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra len
    centralHeader.writeUInt16LE(0, 32); // comment len
    centralHeader.writeUInt16LE(0, 34); // disk start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // relative offset

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressedBuf.length;
  }

  const centralSize = centralParts.reduce((sum, buf) => sum + buf.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function buildStoreManifests(baseManifest) {
  const chromium = { ...baseManifest };
  const firefox = {
    ...baseManifest,
    background: {
      scripts: [baseManifest.background?.service_worker || "background.js"],
    },
    browser_specific_settings: {
      gecko: {
        id: "liveos-bridge@liveos.desktop",
        strict_min_version: "121.0",
      },
    },
  };
  return { chromium, firefox };
}

function packageExtensions({
  sourceDir = path.join(__dirname, "..", "browser-extension"),
  outDir = path.join(__dirname, "..", "dist", "extensions"),
} = {}) {
  const manifestRaw = fs.readFileSync(path.join(sourceDir, "manifest.json"), "utf8");
  const backgroundBuf = fs.readFileSync(path.join(sourceDir, "background.js"));
  const baseManifest = JSON.parse(manifestRaw);
  const { chromium, firefox } = buildStoreManifests(baseManifest);

  fs.mkdirSync(outDir, { recursive: true });

  const edgeChromePath = path.join(outDir, "liveos-edge-chrome-mv3.zip");
  const firefoxPath = path.join(outDir, "liveos-firefox-mv3.zip");

  fs.writeFileSync(
    edgeChromePath,
    createZipBuffer([
      { name: "manifest.json", data: JSON.stringify(chromium, null, 2) },
      { name: "background.js", data: backgroundBuf },
    ])
  );

  fs.writeFileSync(
    firefoxPath,
    createZipBuffer([
      { name: "manifest.json", data: JSON.stringify(firefox, null, 2) },
      { name: "background.js", data: backgroundBuf },
    ])
  );

  return { edgeChromePath, firefoxPath, version: baseManifest.version };
}

if (require.main === module) {
  const result = packageExtensions();
  console.log(`Packaged LiveOS Browser Bridge v${result.version}:`);
  console.log(`- Edge/Chrome MV3: ${result.edgeChromePath}`);
  console.log(`- Firefox AMO MV3: ${result.firefoxPath}`);
}

module.exports = {
  createZipBuffer,
  buildStoreManifests,
  packageExtensions,
};
