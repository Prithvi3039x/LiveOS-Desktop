const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc ^= buffer[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([lenBuf, combined, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", idat),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

function blendPixel(buf, idx, r, g, b, alpha) {
  if (alpha <= 0) return;
  const a = Math.min(1, alpha);
  const inv = 1 - a;
  buf[idx] = Math.round(buf[idx] * inv + r * a);
  buf[idx + 1] = Math.round(buf[idx + 1] * inv + g * a);
  buf[idx + 2] = Math.round(buf[idx + 2] * inv + b * a);
  buf[idx + 3] = Math.round(Math.min(255, buf[idx + 3] + (255 - buf[idx + 3]) * a));
}

function sdRoundedBox(px, py, halfW, halfH, radius) {
  const qx = Math.abs(px) - halfW + radius;
  const qy = Math.abs(py) - halfH + radius;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function renderLiveOsIconRgba(size) {
  const buf = Buffer.alloc(size * size * 4);
  const center = (size - 1) / 2;
  const half = size * 0.46;
  const corner = size * 0.24;
  const borderWidth = Math.max(1.2, size * 0.05);

  const ringRadius = size * 0.19;
  const ringHalfStroke = Math.max(1.0, size * 0.048);
  const tickHalfStroke = Math.max(1.0, size * 0.048);
  const tickInner = size * 0.24;
  const tickOuter = size * 0.34;
  const dotRadius = size * 0.068;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const px = x - center;
      const py = y - center;

      // Background rounded badge (#0D1117 with subtle #111E2E radial glow + #294569 border)
      const dBox = sdRoundedBox(px, py, half, half, corner);
      const boxAlpha = Math.max(0, Math.min(1, 0.5 - dBox));
      if (boxAlpha > 0) {
        const radial = Math.max(0, 1 - Math.hypot(px, py) / (size * 0.55));
        const bgR = Math.round(13 + radial * 6);
        const bgG = Math.round(17 + radial * 14);
        const bgB = Math.round(23 + radial * 24);
        blendPixel(buf, idx, bgR, bgG, bgB, boxAlpha);

        const dBorder = Math.abs(dBox + borderWidth * 0.5) - borderWidth * 0.5;
        const borderAlpha = Math.max(0, Math.min(1, 0.5 - dBorder));
        if (borderAlpha > 0) {
          blendPixel(buf, idx, 41, 69, 105, borderAlpha * boxAlpha);
        }
      }

      // LiveOS #58A6FF ring
      const dRing = Math.abs(Math.hypot(px, py) - ringRadius) - ringHalfStroke;
      const ringAlpha = Math.max(0, Math.min(1, 0.5 - dRing));
      blendPixel(buf, idx, 88, 166, 255, ringAlpha);

      // Four crosshair ticks
      const dTop = sdSegment(px, py, 0, -tickOuter, 0, -tickInner) - tickHalfStroke;
      const dBottom = sdSegment(px, py, 0, tickInner, 0, tickOuter) - tickHalfStroke;
      const dLeft = sdSegment(px, py, -tickOuter, 0, -tickInner, 0) - tickHalfStroke;
      const dRight = sdSegment(px, py, tickInner, 0, tickOuter, 0) - tickHalfStroke;
      const dTicks = Math.min(dTop, dBottom, dLeft, dRight);
      const tickAlpha = Math.max(0, Math.min(1, 0.5 - dTicks));
      blendPixel(buf, idx, 88, 166, 255, tickAlpha);

      // Subtle #3FB950 active focus dot in center
      const dDot = Math.hypot(px, py) - dotRadius;
      const dotAlpha = Math.max(0, Math.min(1, 0.5 - dDot));
      blendPixel(buf, idx, 63, 185, 80, dotAlpha);
    }
  }

  return buf;
}

function encodeIcoFromPngs(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let offset = 6 + entries.length * 16;

  for (const entry of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = entry.size >= 256 ? 0 : entry.size;
    dir[1] = entry.size >= 256 ? 0 : entry.size;
    dir[2] = 0; // palette colors
    dir[3] = 0; // reserved
    dir.writeUInt16LE(1, 4); // planes
    dir.writeUInt16LE(32, 6); // bpp
    dir.writeUInt32LE(entry.png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += entry.png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.png)]);
}

function generateAllIcons() {
  const buildDir = path.join(__dirname, "..", "build");
  if (!fs.existsSync(buildDir)) {
    fs.mkdirSync(buildDir, { recursive: true });
  }

  const icoSizes = [16, 32, 48, 256];
  const pngBySize = new Map();
  for (const size of icoSizes) {
    const rgba = renderLiveOsIconRgba(size);
    pngBySize.set(size, encodePng(size, size, rgba));
  }

  fs.writeFileSync(path.join(buildDir, "icon.png"), pngBySize.get(256));
  fs.writeFileSync(path.join(buildDir, "tray.png"), pngBySize.get(32));
  fs.writeFileSync(
    path.join(buildDir, "icon.ico"),
    encodeIcoFromPngs(icoSizes.map((size) => ({ size, png: pngBySize.get(size) })))
  );

  console.log("Generated build/icon.png, build/tray.png, and build/icon.ico");
}

if (require.main === module) {
  generateAllIcons();
}

module.exports = {
  encodePng,
  encodeIcoFromPngs,
  renderLiveOsIconRgba,
};
