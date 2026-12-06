import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import {
  add3,
  buildBasisFromNormal,
  cross3,
  dot3,
  ensureCCW2D,
  norm3,
  polygonSignedArea2D,
  scale3,
  sub3,
  world3ToLocal2,
} from './math3d';
import { Layer, MaterialType, Panel, Vec2, Vec3 } from './types';

export type ImportUnit = 'auto' | 'mm' | 'cm' | 'm';

export interface HewImportOptions {
  unit?: ImportUnit;
  collapseSolidWalls?: boolean;
}

export interface HewImportResult {
  sourceFormat: 'hew' | 'glb' | 'gltf' | 'stl';
  fileName: string;
  layers: Layer[];
  panels: Panel[];
  stats: {
    rawFaces: number;
    extractedPanels: number;
    collapsedWallPairs: number;
    detectedUnitLabel: string;
    boundingBoxMm: Vec3;
  };
}

const LAYER_COLORS = ['#F59E0B', '#38BDF8', '#34D399', '#A78BFA', '#FB7185', '#2DD4BF'];
const LAYER_MATERIALS: MaterialType[] = ['birch', 'walnut', 'acrylic_amber', 'mdf', 'acrylic_clear'];

// ---------------------------------------------------------------------------
// Minimal Stored / Deflate ZIP Reader (for .hew native files)
// ---------------------------------------------------------------------------

interface ZipEntry {
  name: string;
  method: number;
  data: Uint8Array;
}

async function readZipEntries(buffer: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Locate End of Central Directory (0x06054b50) from end
  let eocdOffset = -1;
  const minOff = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOff; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('ملف .hew غير صالح: ترويسة ZIP مفقودة.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);
  const entries = new Map<string, Uint8Array>();
  const td = new TextDecoder('utf-8');

  const rawEntries: ZipEntry[] = [];
  for (let idx = 0; idx < totalEntries; idx++) {
    if (cdOffset + 46 > bytes.length || view.getUint32(cdOffset, true) !== 0x02014b50) {
      break;
    }
    const method = view.getUint16(cdOffset + 10, true);
    const compSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);

    const name = td.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (localHeaderOffset + 30 > bytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      continue;
    }
    const lNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compSize);
    rawEntries.push({ name, method, data: rawSlice });
  }

  for (const e of rawEntries) {
    if (e.method === 0) {
      entries.set(e.name, e.data);
    } else if (e.method === 8 && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const stream = new Blob([new Uint8Array(e.data)]).stream().pipeThrough(ds);
      const ab = await new Response(stream).arrayBuffer();
      entries.set(e.name, new Uint8Array(ab));
    }
  }

  return entries;
}

// ---------------------------------------------------------------------------
// Hew HEWG Binary Geometry Decoder (docs/dev/HEW_FILE_FORMAT.md §3.1)
// ---------------------------------------------------------------------------

interface HewRawFace {
  outerPoints3D: Vec3[];
  holePoints3D: Vec3[][];
  normal: Vec3;
}

function decodeHewgBinary(bytes: Uint8Array): HewRawFace[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 0;
  const readU8 = () => {
    const v = view.getUint8(off);
    off += 1;
    return v;
  };
  const readU32 = () => {
    const v = view.getUint32(off, true);
    off += 4;
    return v;
  };
  const readF64 = () => {
    const v = view.getFloat64(off, true);
    off += 8;
    return v;
  };
  const skip = (n: number) => {
    off += n;
  };

  if (bytes.length < 18) return [];
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== 'HEWG') {
    throw new Error('بنية ملف HEWG غير معروفة داخل .hew');
  }
  off = 4;
  const version = readU32();
  readU8(); // watertight
  readU32(); // base_material
  if (version >= 2) {
    readU8(); // imported flag
  }

  const vertexCount = readU32();
  const vertices: Vec3[] = [];
  for (let i = 0; i < vertexCount; i++) {
    vertices.push({ x: readF64(), y: readF64(), z: readF64() });
  }

  const faceCount = readU32();
  const faces: HewRawFace[] = [];

  for (let f = 0; f < faceCount; f++) {
    readU32(); // face material id
    if (version >= 3) {
      const hasUv = readU8();
      if (hasUv) skip(8 * 8);
    }

    let surfaceKind = 0;
    if (version >= 4) {
      surfaceKind = readU8();
      if (surfaceKind === 1) skip(7 * 8);
      else if (surfaceKind === 2) skip(4 * 8);
      else if (surfaceKind === 3) skip(8 * 8);
      else if (surfaceKind === 4) skip(7 * 8);
    }

    const outerCount = readU32();
    const outerIdx: number[] = [];
    for (let i = 0; i < outerCount; i++) outerIdx.push(readU32());

    const holeCount = readU32();
    const holesIdx: number[][] = [];
    for (let h = 0; h < holeCount; h++) {
      const jc = readU32();
      const arr: number[] = [];
      for (let j = 0; j < jc; j++) arr.push(readU32());
      holesIdx.push(arr);
    }

    let explicitNormal: Vec3 | null = null;
    if (version >= 11) {
      const hasPlane = readU8();
      if (hasPlane) {
        explicitNormal = norm3({ x: readF64(), y: readF64(), z: readF64() });
        readF64(); // offset
      }
    }

    const totalEdges = outerCount + holesIdx.reduce((acc, h) => acc + h.length, 0);

    if (version >= 6) {
      const softFlag = readU8();
      if (softFlag) skip(totalEdges);
    }
    if (version >= 5) {
      const ecFlag = readU8();
      if (ecFlag) {
        for (let e = 0; e < totalEdges; e++) {
          if (readU8()) skip(4 * 8);
        }
      }
    }
    if (version >= 7) {
      const epFlag = readU8();
      if (epFlag) {
        for (let e = 0; e < totalEdges; e++) {
          if (readU8()) skip(4 * 8);
        }
      }
    }
    if (version >= 8) {
      const bpFlag = readU8();
      if (bpFlag) readU32();
    }
    if (version >= 9) {
      const faFlag = readU8();
      if (faFlag) {
        const len = readU32();
        skip(len);
      }
      const eaFlag = readU8();
      if (eaFlag) {
        for (let e = 0; e < totalEdges; e++) {
          if (readU8()) {
            const len = readU32();
            skip(len);
          }
        }
      }
    }
    if (version >= 10) {
      const crFlag = readU8();
      if (crFlag) skip(totalEdges);
      const blFlag = readU8();
      if (blFlag) skip(6); // u32 blend id + u8 kind + u8 role
    }

    if (outerIdx.length >= 3) {
      const outerPts = outerIdx.map((idx) => vertices[idx]).filter(Boolean);
      const holePts = holesIdx
        .map((loop) => loop.map((idx) => vertices[idx]).filter(Boolean))
        .filter((h) => h.length >= 3);

      let n = explicitNormal ?? computeNewellNormal(outerPts);
      if (surfaceKind === 0 || outerPts.length >= 3) {
        faces.push({
          outerPoints3D: outerPts,
          holePoints3D: holePts,
          normal: norm3(n),
        });
      }
    }
  }

  return faces;
}

// ---------------------------------------------------------------------------
// Geometry Helpers: Coplanar Triangle Clustering -> Polygon Boundary Tracing
// ---------------------------------------------------------------------------

function computeNewellNormal(pts: Vec3[]): Vec3 {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    nx += (a.y - b.y) * (a.z + b.z);
    ny += (a.z - b.z) * (a.x + b.x);
    nz += (a.x - b.x) * (a.y + b.y);
  }
  return norm3({ x: nx, y: ny, z: nz });
}

interface RawTriangle {
  a: Vec3;
  b: Vec3;
  c: Vec3;
  normal: Vec3;
  area: number;
  offset: number;
}

interface ExtractedFace3D {
  name: string;
  layerTag: string;
  outer3D: Vec3[];
  holes3D: Vec3[][];
  normal: Vec3;
  area: number;
}

function quantKey(v: Vec3, precision = 1000): string {
  return `${Math.round(v.x * precision)}_${Math.round(v.y * precision)}_${Math.round(v.z * precision)}`;
}

function simplifyCollinear2D(pts: Vec2[], angleEps = 1e-3): Vec2[] {
  if (pts.length <= 3) return pts;
  const out: Vec2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const curr = pts[i];
    const next = pts[(i + 1) % pts.length];
    const ux = curr.x - prev.x;
    const uy = curr.y - prev.y;
    const vx = next.x - curr.x;
    const vy = next.y - curr.y;
    const lu = Math.hypot(ux, uy);
    const lv = Math.hypot(vx, vy);
    if (lu < 1e-4 || lv < 1e-4) continue;
    const cross = Math.abs(ux * vy - uy * vx) / (lu * lv);
    const dot = (ux * vx + uy * vy) / (lu * lv);
    if (cross > angleEps || dot < 0) {
      out.push(curr);
    }
  }
  return out.length >= 3 ? out : pts;
}

function extractCoplanarPolygonsFromTriangles(
  tris: RawTriangle[],
  baseName: string,
  layerTag: string
): ExtractedFace3D[] {
  if (tris.length === 0) return [];

  // Bucket triangles by quantized normal + plane offset, then BFS connected clusters
  const buckets = new Map<string, number[]>();
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i];
    if (t.area < 1e-4) continue;
    const nx = Math.round(t.normal.x * 50);
    const ny = Math.round(t.normal.y * 50);
    const nz = Math.round(t.normal.z * 50);
    const d = Math.round(t.offset * 5); // ~0.2 unit buckets
    const key = `${nx}_${ny}_${nz}_${d}`;
    const list = buckets.get(key) ?? [];
    list.push(i);
    buckets.set(key, list);
  }

  const results: ExtractedFace3D[] = [];
  let faceSeq = 1;

  for (const indices of buckets.values()) {
    // Sub-cluster by vertex adjacency + exact plane match
    const used = new Set<number>();
    const vertToTris = new Map<string, number[]>();
    for (const idx of indices) {
      const t = tris[idx];
      for (const p of [t.a, t.b, t.c]) {
        const vk = quantKey(p, 200);
        const list = vertToTris.get(vk) ?? [];
        list.push(idx);
        vertToTris.set(vk, list);
      }
    }

    for (const startIdx of indices) {
      if (used.has(startIdx)) continue;
      const cluster: RawTriangle[] = [];
      const queue = [startIdx];
      used.add(startIdx);
      const refTri = tris[startIdx];

      while (queue.length > 0) {
        const curIdx = queue.shift()!;
        const cur = tris[curIdx];
        cluster.push(cur);

        for (const p of [cur.a, cur.b, cur.c]) {
          const neighbors = vertToTris.get(quantKey(p, 200)) ?? [];
          for (const nb of neighbors) {
            if (used.has(nb)) continue;
            const nbTri = tris[nb];
            if (
              dot3(nbTri.normal, refTri.normal) > 0.985 &&
              Math.abs(dot3(sub3(nbTri.a, refTri.a), refTri.normal)) < 0.08
            ) {
              used.add(nb);
              queue.push(nb);
            }
          }
        }
      }

      if (cluster.length === 0) continue;

      // Average cluster normal
      let avgN = { x: 0, y: 0, z: 0 };
      let totalArea = 0;
      for (const t of cluster) {
        avgN = add3(avgN, scale3(t.normal, t.area));
        totalArea += t.area;
      }
      if (totalArea < 1e-4) continue;
      avgN = norm3(avgN);

      // Extract boundary half-edges (directed edges whose reverse is absent in cluster)
      const edgeCounts = new Map<string, { p0: Vec3; p1: Vec3; k0: string; k1: string }>();
      const pairCount = new Map<string, number>();

      for (const t of cluster) {
        const verts = [t.a, t.b, t.c];
        for (let e = 0; e < 3; e++) {
          const p0 = verts[e];
          const p1 = verts[(e + 1) % 3];
          const k0 = quantKey(p0, 200);
          const k1 = quantKey(p1, 200);
          if (k0 === k1) continue;
          const undir = k0 < k1 ? `${k0}|${k1}` : `${k1}|${k0}`;
          pairCount.set(undir, (pairCount.get(undir) ?? 0) + 1);
          edgeCounts.set(`${k0}->${k1}`, { p0, p1, k0, k1 });
        }
      }

      // Keep only boundary directed edges (undirected count === 1)
      const nextMap = new Map<string, { p0: Vec3; p1: Vec3; k0: string; k1: string }[]>();
      for (const edge of edgeCounts.values()) {
        const undir = edge.k0 < edge.k1 ? `${edge.k0}|${edge.k1}` : `${edge.k1}|${edge.k0}`;
        if ((pairCount.get(undir) ?? 0) === 1) {
          const arr = nextMap.get(edge.k0) ?? [];
          arr.push(edge);
          nextMap.set(edge.k0, arr);
        }
      }

      const loops: Vec3[][] = [];
      while (true) {
        let startEdge: { p0: Vec3; p1: Vec3; k0: string; k1: string } | undefined;
        for (const arr of nextMap.values()) {
          if (arr.length > 0) {
            startEdge = arr.pop();
            break;
          }
        }
        if (!startEdge) break;

        const loop: Vec3[] = [startEdge.p0];
        let currKey = startEdge.k1;
        let guard = 0;
        while (currKey !== startEdge.k0 && guard < 10000) {
          guard++;
          const candidates = nextMap.get(currKey);
          if (!candidates || candidates.length === 0) break;
          const nextEdge = candidates.pop()!;
          loop.push(nextEdge.p0);
          currKey = nextEdge.k1;
        }
        if (loop.length >= 3) {
          loops.push(loop);
        }
      }

      if (loops.length === 0) continue;

      // Sort loops by absolute projected area descending: largest is outer, smaller are holes
      const basis = buildBasisFromNormal(avgN);
      const origin = cluster[0].a;
      const scored = loops
        .map((lp) => {
          const pts2 = lp.map((p) => world3ToLocal2(p, origin, basis.uAxis, basis.vAxis));
          return { lp, absArea: Math.abs(polygonSignedArea2D(pts2)) };
        })
        .sort((a, b) => b.absArea - a.absArea);

      if (scored[0].absArea < 1e-4) continue;

      results.push({
        name: `${baseName}_${faceSeq++}`,
        layerTag,
        outer3D: scored[0].lp,
        holes3D: scored.slice(1).filter((h) => h.absArea > 1e-4).map((h) => h.lp),
        normal: avgN,
        area: scored[0].absArea,
      });
    }
  }

  return results;
}

// ---------------------------------------------------------------------------
// Coordinate Normalization & Panel Conversion
// ---------------------------------------------------------------------------

function resolveScaleFactor(maxDimRaw: number, format: 'hew' | 'glb' | 'gltf' | 'stl', unitOpt: ImportUnit): { scale: number; label: string } {
  if (unitOpt === 'mm') return { scale: 1, label: 'mm (يدوي)' };
  if (unitOpt === 'cm') return { scale: 10, label: 'cm (يدوي)' };
  if (unitOpt === 'm') return { scale: 1000, label: 'm (يدوي)' };

  // Auto-detect using format specification (docs/INTEROP.md) + size sanity
  if (format === 'stl') {
    if (maxDimRaw > 0 && maxDimRaw < 8) {
      return { scale: 1000, label: 'm ← mm (تقدير تلقائي)' };
    }
    return { scale: 1, label: 'mm (معيار STL)' };
  }
  // .hew and .glb/.gltf are meters per docs/INTEROP.md & HEW_FILE_FORMAT.md
  if (maxDimRaw > 15) {
    // Already in millimeters or centimeters
    return { scale: 1, label: 'mm (تقدير تلقائي)' };
  }
  return { scale: 1000, label: 'm ← mm (معيار Hew)' };
}

function buildPanelsAndLayers(
  faces: ExtractedFace3D[],
  format: 'hew' | 'glb' | 'gltf' | 'stl',
  fileName: string,
  options: HewImportOptions
): HewImportResult {
  const unitOpt = options.unit ?? 'auto';
  const collapseSolidWalls = options.collapseSolidWalls ?? true;

  // Compute raw bounding box to determine unit scale
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const f of faces) {
    for (const p of f.outer3D) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.z < minZ) minZ = p.z;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
      if (p.z > maxZ) maxZ = p.z;
    }
  }
  const maxDimRaw = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 0);
  const { scale, label: detectedUnitLabel } = resolveScaleFactor(maxDimRaw, format, unitOpt);

  // Scale faces to mm and center X/Z, sit minY on y = 0
  const cx = ((minX + maxX) * 0.5) * scale;
  const cz = ((minZ + maxZ) * 0.5) * scale;
  const baseY = minY * scale;

  const scaledFaces = faces
    .map((f) => {
      const mapPt = (p: Vec3): Vec3 => ({
        x: p.x * scale - cx,
        y: p.y * scale - baseY,
        z: p.z * scale - cz,
      });
      const outer3D = f.outer3D.map(mapPt);
      const holes3D = f.holes3D.map((h) => h.map(mapPt));
      const areaMm2 = f.area * scale * scale;
      return { ...f, outer3D, holes3D, area: areaMm2 };
    })
    .filter((f) => f.area >= 9 && f.outer3D.length >= 3); // skip tiny micro-slivers < 9mm^2

  // Convert each face to local 2D panel representation
  interface TempPanel {
    panel: Panel;
    area: number;
    minDim: number;
    maxDim: number;
    center: Vec3;
    layerTag: string;
  }

  let tempPanels: TempPanel[] = scaledFaces.map((f, idx) => {
    const centroid = f.outer3D.reduce(
      (acc, p) => add3(acc, p),
      { x: 0, y: 0, z: 0 }
    );
    const center = scale3(centroid, 1 / f.outer3D.length);

    // Pick longest boundary edge as U hint for crisp horizontal alignment
    let bestEdge = sub3(f.outer3D[1], f.outer3D[0]);
    let bestLen = 0;
    for (let i = 0; i < f.outer3D.length; i++) {
      const e = sub3(f.outer3D[(i + 1) % f.outer3D.length], f.outer3D[i]);
      const l = Math.hypot(e.x, e.y, e.z);
      if (l > bestLen) {
        bestLen = l;
        bestEdge = e;
      }
    }

    const basis = buildBasisFromNormal(f.normal, bestEdge);
    const rawOutline = f.outer3D.map((p) => world3ToLocal2(p, center, basis.uAxis, basis.vAxis));
    const outline = simplifyCollinear2D(ensureCCW2D(rawOutline));
    const holes = f.holes3D.map((h) =>
      simplifyCollinear2D(
        ensureCCW2D(h.map((p) => world3ToLocal2(p, center, basis.uAxis, basis.vAxis)))
      )
    );

    let loX = Infinity, hiX = -Infinity, loY = Infinity, hiY = -Infinity;
    for (const p of outline) {
      if (p.x < loX) loX = p.x;
      if (p.x > hiX) hiX = p.x;
      if (p.y < loY) loY = p.y;
      if (p.y > hiY) hiY = p.y;
    }
    const w = hiX - loX;
    const h = hiY - loY;

    return {
      panel: {
        id: `imp_panel_${idx + 1}`,
        name: f.name || `لوح مستورد ${idx + 1}`,
        layerId: f.layerTag,
        origin: center,
        uAxis: basis.uAxis,
        vAxis: basis.vAxis,
        normal: basis.normal,
        outline,
        holes,
      },
      area: f.area,
      minDim: Math.min(w, h),
      maxDim: Math.max(w, h),
      center,
      layerTag: f.layerTag,
    };
  });

  // Optional Solid Wall Pair Collapse (e.g., if user already Push/Pulled a 4mm plank in Hew3D)
  let collapsedWallPairs = 0;
  if (collapseSolidWalls && tempPanels.length >= 2) {
    const removed = new Set<number>();
    const detectedThicknesses: number[] = [];

    for (let i = 0; i < tempPanels.length; i++) {
      if (removed.has(i)) continue;
      const a = tempPanels[i];
      for (let j = i + 1; j < tempPanels.length; j++) {
        if (removed.has(j)) continue;
        const b = tempPanels[j];
        // Opposite normals
        if (dot3(a.panel.normal, b.panel.normal) > -0.985) continue;
        // Similar areas
        const areaRatio = Math.min(a.area, b.area) / Math.max(a.area, b.area);
        if (areaRatio < 0.78) continue;

        const diff = sub3(b.center, a.center);
        const normalDist = Math.abs(dot3(diff, a.panel.normal));
        const inPlaneShift = Math.hypot(
          diff.x - dot3(diff, a.panel.normal) * a.panel.normal.x,
          diff.y - dot3(diff, a.panel.normal) * a.panel.normal.y,
          diff.z - dot3(diff, a.panel.normal) * a.panel.normal.z
        );

        // Typical laser plate thickness 0.8mm..24mm and smaller than the plate's own span
        if (
          normalDist >= 0.8 &&
          normalDist <= 24 &&
          normalDist < a.minDim * 0.45 &&
          inPlaneShift <= Math.max(4, normalDist * 0.6)
        ) {
          // Collapse b into mid-plane of a & b
          a.panel.origin = scale3(add3(a.center, b.center), 0.5);
          a.center = a.panel.origin;
          removed.add(j);
          detectedThicknesses.push(normalDist);
          collapsedWallPairs++;
          break;
        }
      }
    }

    // Also strip thin side-cap rectangles whose minor width matches a detected plank thickness
    if (detectedThicknesses.length > 0) {
      const medianT = detectedThicknesses.sort((x, y) => x - y)[Math.floor(detectedThicknesses.length / 2)];
      for (let i = 0; i < tempPanels.length; i++) {
        if (removed.has(i)) continue;
        const p = tempPanels[i];
        if (Math.abs(p.minDim - medianT) <= 0.6 && p.maxDim > p.minDim * 2.2) {
          removed.add(i);
        }
      }
    }

    tempPanels = tempPanels.filter((_, idx) => !removed.has(idx));
  }

  // Group into Layers cleanly
  const tagMap = new Map<string, Layer>();
  const finalPanels: Panel[] = [];

  for (const tp of tempPanels) {
    const tag = tp.layerTag || 'مستورد من Hew3D';
    let layer = tagMap.get(tag);
    if (!layer) {
      const idx = tagMap.size;
      layer = {
        id: `imp_layer_${idx + 1}`,
        name: tag,
        color: LAYER_COLORS[idx % LAYER_COLORS.length],
        visible: true,
        locked: false,
        material: LAYER_MATERIALS[idx % LAYER_MATERIALS.length],
      };
      tagMap.set(tag, layer);
    }
    finalPanels.push({
      ...tp.panel,
      layerId: layer.id,
    });
  }

  const layers = Array.from(tagMap.values());
  if (layers.length === 0) {
    layers.push({
      id: 'imp_layer_1',
      name: 'طبقة مستوردة',
      color: LAYER_COLORS[0],
      visible: true,
      locked: false,
      material: 'birch',
    });
  }

  // Recompute final mm bounding box
  let fMinX = Infinity, fMaxX = -Infinity;
  let fMinY = Infinity, fMaxY = -Infinity;
  let fMinZ = Infinity, fMaxZ = -Infinity;
  for (const f of scaledFaces) {
    for (const p of f.outer3D) {
      if (p.x < fMinX) fMinX = p.x;
      if (p.x > fMaxX) fMaxX = p.x;
      if (p.y < fMinY) fMinY = p.y;
      if (p.y > fMaxY) fMaxY = p.y;
      if (p.z < fMinZ) fMinZ = p.z;
      if (p.z > fMaxZ) fMaxZ = p.z;
    }
  }

  return {
    sourceFormat: format,
    fileName,
    layers,
    panels: finalPanels,
    stats: {
      rawFaces: faces.length,
      extractedPanels: finalPanels.length,
      collapsedWallPairs,
      detectedUnitLabel,
      boundingBoxMm: {
        x: Math.round(Math.max(0, fMaxX - fMinX) * 10) / 10,
        y: Math.round(Math.max(0, fMaxY - fMinY) * 10) / 10,
        z: Math.round(Math.max(0, fMaxZ - fMinZ) * 10) / 10,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Format-Specific Entry Points
// ---------------------------------------------------------------------------

function applyPose3x4(p: Vec3, pose?: number[]): Vec3 {
  if (!pose || pose.length < 12) return p;
  return {
    x: pose[0] * p.x + pose[1] * p.y + pose[2] * p.z + pose[3],
    y: pose[4] * p.x + pose[5] * p.y + pose[6] * p.z + pose[7],
    z: pose[8] * p.x + pose[9] * p.y + pose[10] * p.z + pose[11],
  };
}

function applyPoseDir3x4(d: Vec3, pose?: number[]): Vec3 {
  if (!pose || pose.length < 12) return d;
  return norm3({
    x: pose[0] * d.x + pose[1] * d.y + pose[2] * d.z,
    y: pose[4] * d.x + pose[5] * d.y + pose[6] * d.z,
    z: pose[8] * d.x + pose[9] * d.y + pose[10] * d.z,
  });
}

function hewZUpToViewportYUp(p: Vec3): Vec3 {
  // Right-handed rotation -90deg around X: (x, y, z) -> (x, z, -y)
  return { x: p.x, y: p.z, z: -p.y };
}

interface HewManifestNodeRef {
  kind: 'object' | 'group' | 'instance';
  id: number;
}

interface HewManifestObject {
  id: number;
  geometry: string;
  name?: string;
  tags?: string[][];
}

interface HewManifestGroup {
  id: number;
  name?: string;
  tags?: string[][];
  members?: HewManifestNodeRef[];
}

interface HewManifestComponent {
  id: number;
  name?: string;
  members?: HewManifestNodeRef[];
}

interface HewManifestInstance {
  id: number;
  def: number;
  pose?: number[];
  name?: string;
  tags?: string[][];
}

interface HewManifest {
  objects?: HewManifestObject[];
  groups?: HewManifestGroup[];
  components?: HewManifestComponent[];
  instances?: HewManifestInstance[];
  roots?: HewManifestNodeRef[];
}

function composePose3x4(parent: number[] | undefined, child: number[] | undefined): number[] | undefined {
  if (!parent) return child;
  if (!child) return parent;
  const out = new Array<number>(12);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      out[r * 4 + c] =
        parent[r * 4 + 0] * child[0 * 4 + c] +
        parent[r * 4 + 1] * child[1 * 4 + c] +
        parent[r * 4 + 2] * child[2 * 4 + c] +
        (c === 3 ? parent[r * 4 + 3] : 0);
    }
  }
  return out;
}

async function importNativeHewFile(
  buffer: ArrayBuffer,
  fileName: string,
  options: HewImportOptions
): Promise<HewImportResult> {
  const zipEntries = await readZipEntries(buffer);
  const manifestBytes = zipEntries.get('manifest.json');
  if (!manifestBytes) {
    throw new Error('ملف .hew لا يحتوي على manifest.json');
  }
  const manifest = JSON.parse(new TextDecoder('utf-8').decode(manifestBytes)) as HewManifest;

  const decodedCache = new Map<number, HewRawFace[]>();
  const objById = new Map<number, HewManifestObject>();
  for (const obj of manifest.objects ?? []) {
    objById.set(obj.id, obj);
    const geomBytes = zipEntries.get(obj.geometry);
    if (geomBytes) {
      decodedCache.set(obj.id, decodeHewgBinary(geomBytes));
    }
  }

  const groupById = new Map<number, HewManifestGroup>();
  for (const g of manifest.groups ?? []) groupById.set(g.id, g);
  const compById = new Map<number, HewManifestComponent>();
  for (const c of manifest.components ?? []) compById.set(c.id, c);
  const instById = new Map<number, HewManifestInstance>();
  for (const i of manifest.instances ?? []) instById.set(i.id, i);

  const faces: ExtractedFace3D[] = [];
  let visitedObjects = 0;

  const visitNode = (
    ref: HewManifestNodeRef,
    pose: number[] | undefined,
    inheritedTag: string | undefined
  ) => {
    if (ref.kind === 'object') {
      const obj = objById.get(ref.id);
      const rawFaces = decodedCache.get(ref.id);
      if (!obj || !rawFaces) return;
      visitedObjects++;
      const tagStr =
        obj.tags?.[0]?.join(' / ') ||
        inheritedTag ||
        obj.name ||
        `طبقة ${visitedObjects}`;

      rawFaces.forEach((rf, idx) => {
        const outer3D = rf.outerPoints3D.map((pt) => hewZUpToViewportYUp(applyPose3x4(pt, pose)));
        const holes3D = rf.holePoints3D.map((h) =>
          h.map((pt) => hewZUpToViewportYUp(applyPose3x4(pt, pose)))
        );
        const normal = hewZUpToViewportYUp(applyPoseDir3x4(rf.normal, pose));
        const basis = buildBasisFromNormal(normal);
        const pts2 = outer3D.map((p) => world3ToLocal2(p, outer3D[0], basis.uAxis, basis.vAxis));
        const area = Math.abs(polygonSignedArea2D(pts2));
        faces.push({
          name: `${obj.name || `مجسم ${obj.id + 1}`} · وجه ${idx + 1}`,
          layerTag: tagStr,
          outer3D,
          holes3D,
          normal,
          area,
        });
      });
    } else if (ref.kind === 'group') {
      const grp = groupById.get(ref.id);
      if (!grp) return;
      const tag = grp.tags?.[0]?.join(' / ') || grp.name || inheritedTag;
      for (const m of grp.members ?? []) {
        visitNode(m, pose, tag);
      }
    } else if (ref.kind === 'instance') {
      const inst = instById.get(ref.id);
      if (!inst) return;
      const comp = compById.get(inst.def);
      const nextPose = composePose3x4(pose, inst.pose);
      const tag = inst.tags?.[0]?.join(' / ') || inst.name || comp?.name || inheritedTag;
      for (const m of comp?.members ?? []) {
        visitNode(m, nextPose, tag);
      }
    }
  };

  if (manifest.roots && manifest.roots.length > 0) {
    for (const r of manifest.roots) {
      visitNode(r, undefined, undefined);
    }
  } else {
    for (const obj of manifest.objects ?? []) {
      visitNode({ kind: 'object', id: obj.id }, undefined, undefined);
    }
  }

  return buildPanelsAndLayers(faces, 'hew', fileName, options);
}

function geometryToRawTriangles(
  geometry: THREE.BufferGeometry,
  matrixWorld: THREE.Matrix4,
  zUpToYUp: boolean
): RawTriangle[] {
  const pos = geometry.getAttribute('position');
  if (!pos) return [];

  const idx = geometry.getIndex();
  const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
  const tris: RawTriangle[] = [];
  const tmp = new THREE.Vector3();

  const readVert = (vertIndex: number): Vec3 => {
    tmp.fromBufferAttribute(pos, vertIndex).applyMatrix4(matrixWorld);
    if (zUpToYUp) {
      return { x: tmp.x, y: tmp.z, z: -tmp.y };
    }
    return { x: tmp.x, y: tmp.y, z: tmp.z };
  };

  for (let i = 0; i < triCount; i++) {
    const i0 = idx ? idx.getX(i * 3) : i * 3;
    const i1 = idx ? idx.getX(i * 3 + 1) : i * 3 + 1;
    const i2 = idx ? idx.getX(i * 3 + 2) : i * 3 + 2;
    const a = readVert(i0);
    const b = readVert(i1);
    const c = readVert(i2);
    const cr = cross3(sub3(b, a), sub3(c, a));
    const doubleArea = Math.hypot(cr.x, cr.y, cr.z);
    if (doubleArea < 1e-8) continue;
    const normal = { x: cr.x / doubleArea, y: cr.y / doubleArea, z: cr.z / doubleArea };
    const offset = dot3(normal, a);
    tris.push({ a, b, c, normal, area: doubleArea * 0.5, offset });
  }

  return tris;
}

async function importGltfOrGlbFile(
  buffer: ArrayBuffer,
  ext: 'glb' | 'gltf',
  fileName: string,
  options: HewImportOptions
): Promise<HewImportResult> {
  const loader = new GLTFLoader();
  const payload = ext === 'gltf' ? new TextDecoder('utf-8').decode(buffer) : buffer;
  const gltf = await loader.parseAsync(payload, '');
  gltf.scene.updateMatrixWorld(true);

  const faces: ExtractedFace3D[] = [];
  let meshSeq = 0;

  gltf.scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.geometry) {
      meshSeq++;
      const tris = geometryToRawTriangles(obj.geometry, obj.matrixWorld, false);
      const baseName = obj.name || `عنصر ${meshSeq}`;
      const layerTag = obj.parent?.name && obj.parent.name !== 'Scene' ? obj.parent.name : baseName;
      faces.push(...extractCoplanarPolygonsFromTriangles(tris, baseName, layerTag));
    }
  });

  return buildPanelsAndLayers(faces, ext, fileName, options);
}

async function importStlFile(
  buffer: ArrayBuffer,
  fileName: string,
  options: HewImportOptions
): Promise<HewImportResult> {
  const loader = new STLLoader();
  const geometry = loader.parse(buffer);
  const identity = new THREE.Matrix4();
  // Hew exports STL in Z-up millimeters per docs/INTEROP.md
  const tris = geometryToRawTriangles(geometry, identity, true);
  const baseName = fileName.replace(/\.stl$/i, '') || 'نموذج STL';
  const faces = extractCoplanarPolygonsFromTriangles(tris, baseName, 'نموذج STL المستورد');
  return buildPanelsAndLayers(faces, 'stl', fileName, options);
}

export async function importHew3DFile(
  file: File,
  options: HewImportOptions = {}
): Promise<HewImportResult> {
  const buffer = await file.arrayBuffer();
  return importHew3DBuffer(buffer, file.name, options);
}

export async function importHew3DBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  options: HewImportOptions = {}
): Promise<HewImportResult> {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.hew')) {
    return importNativeHewFile(buffer, fileName, options);
  }
  if (lower.endsWith('.glb')) {
    return importGltfOrGlbFile(buffer, 'glb', fileName, options);
  }
  if (lower.endsWith('.gltf')) {
    return importGltfOrGlbFile(buffer, 'gltf', fileName, options);
  }
  if (lower.endsWith('.stl')) {
    return importStlFile(buffer, fileName, options);
  }
  throw new Error('صيغة الملف غير مدعومة. الصيغ المدعومة من app.hew3d.com هي: .hew و .glb و .gltf و .stl');
}
