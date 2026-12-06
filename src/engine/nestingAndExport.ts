import { bounds2D } from './math3d';
import { JointedPanel2D, NestedPart, Vec2 } from './types';

function rotatePts90(pts: Vec2[], origHeight: number): Vec2[] {
  // Rotate 90 deg CCW around origin then shift +X by origHeight so minX=0, minY=0
  return pts.map((p) => ({ x: origHeight - p.y, y: p.x }));
}

export interface NestingResult {
  parts: NestedPart[];
  usedWidthMm: number;
  usedHeightMm: number;
  totalCutLengthMm: number;
  utilizationPct: number;
  overflowCount: number;
}

/**
 * Unfolds and packs all jointed 2D panels onto a flat laser cutter bed.
 */
export function nestPanelsOnLaserBed(
  panels2D: JointedPanel2D[],
  bedWidthMm: number,
  bedHeightMm: number,
  marginMm = 6,
  allowRotate90 = true
): NestingResult {
  interface Prepared {
    panel: JointedPanel2D;
    outline: Vec2[];
    holes: Vec2[][];
    w: number;
    h: number;
    rotated90: boolean;
  }

  const prepared: Prepared[] = panels2D.map((panel) => {
    const b = bounds2D(panel.outline);
    const normOutline = panel.outline.map((p) => ({
      x: p.x - b.minX,
      y: p.y - b.minY,
    }));
    const normHoles = panel.holes.map((h) =>
      h.map((p) => ({ x: p.x - b.minX, y: p.y - b.minY }))
    );

    if (allowRotate90 && b.height > b.width * 1.15 && b.height <= bedWidthMm - marginMm * 2) {
      return {
        panel,
        outline: rotatePts90(normOutline, b.height),
        holes: normHoles.map((h) => rotatePts90(h, b.height)),
        w: b.height,
        h: b.width,
        rotated90: true,
      };
    }

    return {
      panel,
      outline: normOutline,
      holes: normHoles,
      w: b.width,
      h: b.height,
      rotated90: false,
    };
  });

  // Sort tallest first (First-Fit Decreasing Height shelf packing)
  prepared.sort((a, b) => b.h - a.h);

  const nested: NestedPart[] = [];
  let cursorX = marginMm;
  let cursorY = marginMm;
  let rowHeight = 0;
  let maxUsedX = 0;
  let maxUsedY = 0;
  let totalArea = 0;
  let totalCutLengthMm = 0;
  let overflowCount = 0;

  for (const item of prepared) {
    if (cursorX + item.w + marginMm > bedWidthMm && cursorX > marginMm) {
      cursorX = marginMm;
      cursorY += rowHeight + marginMm;
      rowHeight = 0;
    }

    const placedX = cursorX;
    const placedY = cursorY;

    if (placedY + item.h + marginMm > bedHeightMm || placedX + item.w + marginMm > bedWidthMm) {
      overflowCount++;
    }

    nested.push({
      panelId: item.panel.panelId,
      name: item.panel.name,
      layerColor: item.panel.layerColor,
      x: placedX,
      y: placedY,
      rotated90: item.rotated90,
      width: item.w,
      height: item.h,
      outline: item.outline,
      holes: item.holes,
      cutLengthMm: item.panel.cutLengthMm,
    });

    cursorX += item.w + marginMm;
    if (item.h > rowHeight) rowHeight = item.h;
    if (placedX + item.w > maxUsedX) maxUsedX = placedX + item.w;
    if (placedY + item.h > maxUsedY) maxUsedY = placedY + item.h;

    totalArea += item.panel.areaMm2;
    totalCutLengthMm += item.panel.cutLengthMm;
  }

  const bedArea = Math.max(bedWidthMm * bedHeightMm, 1);
  const utilizationPct = Math.min(100, Math.round((totalArea / bedArea) * 1000) / 10);

  return {
    parts: nested,
    usedWidthMm: Math.round(maxUsedX * 10) / 10,
    usedHeightMm: Math.round(maxUsedY * 10) / 10,
    totalCutLengthMm: Math.round(totalCutLengthMm * 10) / 10,
    utilizationPct,
    overflowCount,
  };
}

/**
 * Generates an AutoCAD AC1015 (R2000) DXF file in exact millimeters,
 * compatible with LightBurn, RDWorks, LaserCAD, CorelDRAW, and AutoCAD.
 */
export function exportNestedToDXF(
  parts: NestedPart[],
  bedWidthMm: number,
  bedHeightMm: number,
  includeLabels = true
): string {
  const lines: string[] = [];
  const push = (code: number | string, val: number | string) => {
    lines.push(String(code), String(val));
  };

  // HEADER
  push(0, 'SECTION');
  push(2, 'HEADER');
  push(9, '$ACADVER');
  push(1, 'AC1015');
  push(9, '$INSUNITS');
  push(70, 4); // 4 = Millimeters
  push(9, '$MEASUREMENT');
  push(70, 1); // 1 = Metric
  push(0, 'ENDSEC');

  // TABLES (Layers: CUT=Red 1, INNER_CUT=Blue 5, ENGRAVE=Green 3)
  push(0, 'SECTION');
  push(2, 'TABLES');
  push(0, 'TABLE');
  push(2, 'LAYER');
  push(70, 3);

  const addLayerDef = (name: string, aciColor: number) => {
    push(0, 'LAYER');
    push(2, name);
    push(70, 0);
    push(62, aciColor);
    push(6, 'CONTINUOUS');
  };
  addLayerDef('CUT', 1);
  addLayerDef('INNER_CUT', 5);
  addLayerDef('ENGRAVE', 3);

  push(0, 'ENDTAB');
  push(0, 'ENDSEC');

  // ENTITIES
  push(0, 'SECTION');
  push(2, 'ENTITIES');

  const writePolyline = (pts: Vec2[], offsetX: number, offsetY: number, layer: string) => {
    if (pts.length < 3) return;
    push(0, 'LWPOLYLINE');
    push(8, layer);
    push(90, pts.length);
    push(70, 1); // 1 = Closed polyline
    for (const p of pts) {
      const wx = (offsetX + p.x).toFixed(3);
      // Invert Y so DXF +Y-up matches 2D bed layout cleanly
      const wy = (bedHeightMm - (offsetY + p.y)).toFixed(3);
      push(10, wx);
      push(20, wy);
    }
  };

  // Optional sheet boundary on ENGRAVE layer
  writePolyline(
    [
      { x: 0, y: 0 },
      { x: bedWidthMm, y: 0 },
      { x: bedWidthMm, y: bedHeightMm },
      { x: 0, y: bedHeightMm },
    ],
    0,
    0,
    'ENGRAVE'
  );

  for (let idx = 0; idx < parts.length; idx++) {
    const part = parts[idx];
    writePolyline(part.outline, part.x, part.y, 'CUT');
    for (const hole of part.holes) {
      writePolyline(hole, part.x, part.y, 'INNER_CUT');
    }

    if (includeLabels) {
      const cx = (part.x + part.width * 0.5).toFixed(2);
      const cy = (bedHeightMm - (part.y + part.height * 0.5)).toFixed(2);
      push(0, 'TEXT');
      push(8, 'ENGRAVE');
      push(10, cx);
      push(20, cy);
      push(30, '0.0');
      push(40, '4.5');
      push(1, `P${idx + 1}: ${part.name}`);
      push(72, 1); // Horizontal center
      push(11, cx);
      push(21, cy);
      push(31, '0.0');
    }
  }

  push(0, 'ENDSEC');
  push(0, 'EOF');

  return lines.join('\n');
}

/**
 * Generates an exact-millimeter SVG file ready for LightBurn, Glowforge, or Inkscape.
 */
export function exportNestedToSVG(
  parts: NestedPart[],
  bedWidthMm: number,
  bedHeightMm: number,
  includeLabels = true
): string {
  const pathFromPts = (pts: Vec2[], ox: number, oy: number) => {
    if (pts.length < 3) return '';
    return (
      pts
        .map((p, i) => `${i === 0 ? 'M' : 'L'}${(ox + p.x).toFixed(3)},${(oy + p.y).toFixed(3)}`)
        .join(' ') + ' Z'
    );
  };

  const escapeXml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const elements: string[] = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const outerD = pathFromPts(part.outline, part.x, part.y);
    elements.push(
      `  <g id="part_${i + 1}" data-name="${escapeXml(part.name)}">`
    );
    for (const hole of part.holes) {
      const holeD = pathFromPts(hole, part.x, part.y);
      elements.push(
        `    <path d="${holeD}" fill="none" stroke="#0066FF" stroke-width="0.2" />`
      );
    }
    elements.push(
      `    <path d="${outerD}" fill="none" stroke="#FF0000" stroke-width="0.2" />`
    );
    if (includeLabels) {
      const cx = (part.x + part.width * 0.5).toFixed(2);
      const cy = (part.y + part.height * 0.5).toFixed(2);
      elements.push(
        `    <text x="${cx}" y="${cy}" fill="#00AA44" font-family="sans-serif" font-size="4.5" text-anchor="middle" dominant-baseline="middle">P${i + 1} · ${escapeXml(part.name)}</text>`
      );
    }
    elements.push(`  </g>`);
  }

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${bedWidthMm}mm" height="${bedHeightMm}mm" viewBox="0 0 ${bedWidthMm} ${bedHeightMm}">`,
    `  <rect x="0" y="0" width="${bedWidthMm}" height="${bedHeightMm}" fill="none" stroke="#888888" stroke-width="0.2" stroke-dasharray="2,2" />`,
    ...elements,
    `</svg>`,
  ].join('\n');
}
