// Minimal zip writer. Files are stored without compression: exported translation files are
// small, and a stored zip needs only headers and a CRC-32, not a DEFLATE encoder.
// No Zip64, so the archive must stay under 4 GB and 65,535 files.

export interface ZipFile {
  path: string;
  content: string;
}

let crcTable: Uint32Array | undefined;

export function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c;
    }
  }
  let crc = -1;
  for (const byte of data) crc = crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

/** Builds a zip archive with every file stored uncompressed, file names in UTF-8. */
export function zip(files: ZipFile[], date = new Date()): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  // MS-DOS date and time, local time, 2-second resolution.
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const dosDate =
    ((Math.max(date.getFullYear(), 1980) - 1980) << 9) |
    ((date.getMonth() + 1) << 5) |
    date.getDate();

  const entries = files.map((file) => {
    const name = encoder.encode(file.path);
    const data = encoder.encode(file.content);
    return { name, data, crc: crc32(data) };
  });
  const localSize = entries.reduce((sum, e) => sum + 30 + e.name.length + e.data.length, 0);
  const centralSize = entries.reduce((sum, e) => sum + 46 + e.name.length, 0);
  const out = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(out.buffer);
  const u16 = (at: number, value: number) => view.setUint16(at, value, true);
  const u32 = (at: number, value: number) => view.setUint32(at, value, true);

  // Fields shared by the local header (from offset 4) and the central header (from offset 6):
  // version needed, flags (bit 11: UTF-8 names), method 0 (stored), time, date, CRC, sizes,
  // name length. The extra field length after them stays 0.
  const common = (at: number, e: (typeof entries)[number]) => {
    u16(at, 20);
    u16(at + 2, 0x0800);
    u16(at + 6, dosTime);
    u16(at + 8, dosDate);
    u32(at + 10, e.crc);
    u32(at + 14, e.data.length);
    u32(at + 18, e.data.length);
    u16(at + 22, e.name.length);
  };

  let pos = 0;
  const offsets: number[] = [];
  for (const e of entries) {
    offsets.push(pos);
    u32(pos, 0x04034b50);
    common(pos + 4, e);
    out.set(e.name, pos + 30);
    out.set(e.data, pos + 30 + e.name.length);
    pos += 30 + e.name.length + e.data.length;
  }
  entries.forEach((e, i) => {
    u32(pos, 0x02014b50);
    u16(pos + 4, 20); // version made by
    common(pos + 6, e);
    u32(pos + 42, offsets[i]!);
    out.set(e.name, pos + 46);
    pos += 46 + e.name.length;
  });
  // End of central directory record.
  u32(pos, 0x06054b50);
  u16(pos + 8, entries.length);
  u16(pos + 10, entries.length);
  u32(pos + 12, centralSize);
  u32(pos + 16, localSize);
  return out;
}
