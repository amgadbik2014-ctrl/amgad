/**
 * Stored (uncompressed) ZIP builder with CRC-32, matching Hew3D's exact `.hewplugin` package format
 * (app/src/plugins/storedZip.ts in github.com/hew3d/hew).
 */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function buildStoredZip(entries: ReadonlyArray<readonly [string, Uint8Array]>): Uint8Array {
  const enc = new TextEncoder();
  const list = entries.map(([name, data]) => ({
    name: enc.encode(name),
    data,
  }));

  const LOCAL_HEADER = 30;
  const CENTRAL_HEADER = 46;
  const END_RECORD = 22;

  let totalSize = END_RECORD;
  for (const e of list) {
    totalSize += LOCAL_HEADER + CENTRAL_HEADER + 2 * e.name.length + e.data.length;
  }

  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);
  let at = 0;
  const offsets: number[] = [];
  const crcs: number[] = [];

  for (const e of list) {
    const crc = crc32(e.data);
    offsets.push(at);
    crcs.push(crc);

    view.setUint32(at, 0x04034b50, true); // Local file header signature
    view.setUint16(at + 4, 20, true); // Version needed
    view.setUint16(at + 6, 0x0800, true); // UTF-8 flag
    view.setUint16(at + 8, 0, true); // Compression = 0 (stored)
    view.setUint32(at + 14, crc, true);
    view.setUint32(at + 18, e.data.length, true);
    view.setUint32(at + 22, e.data.length, true);
    view.setUint16(at + 26, e.name.length, true);
    out.set(e.name, at + LOCAL_HEADER);
    out.set(e.data, at + LOCAL_HEADER + e.name.length);
    at += LOCAL_HEADER + e.name.length + e.data.length;
  }

  const cdOffset = at;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    view.setUint32(at, 0x02014b50, true); // Central directory signature
    view.setUint16(at + 4, 20, true);
    view.setUint16(at + 6, 20, true);
    view.setUint16(at + 8, 0x0800, true);
    view.setUint16(at + 10, 0, true); // Stored
    view.setUint32(at + 16, crcs[i], true);
    view.setUint32(at + 20, e.data.length, true);
    view.setUint32(at + 24, e.data.length, true);
    view.setUint16(at + 28, e.name.length, true);
    view.setUint32(at + 42, offsets[i], true);
    out.set(e.name, at + CENTRAL_HEADER);
    at += CENTRAL_HEADER + e.name.length;
  }

  const cdSize = at - cdOffset;
  view.setUint32(at, 0x06054b50, true); // End of central directory
  view.setUint16(at + 8, list.length, true);
  view.setUint16(at + 10, list.length, true);
  view.setUint32(at + 12, cdSize, true);
  view.setUint32(at + 16, cdOffset, true);

  return out;
}
