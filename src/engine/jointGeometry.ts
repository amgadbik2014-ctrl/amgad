import {
  add3,
  buildBasisFromNormal,
  clipLineAgainstPolygon2D,
  cross3,
  dist3,
  dot3,
  ensureCCW2D,
  len3,
  local2ToWorld3,
  norm3,
  pointInPolygon2D,
  polygonPerimeter2D,
  polygonSignedArea2D,
  scale3,
  signedDistanceToPlane,
  sub3,
  world3ToLocal2,
} from './math3d';
import {
  FingerJointConfig,
  JointedPanel2D,
  Layer,
  Panel,
  SeamCandidate,
  Vec2,
  Vec3,
} from './types';

/**
 * Computes dihedral angle in degrees between two panel planes in (0, 180].
 */
export function computeDihedralAngleDeg(nA: Vec3, nB: Vec3): number {
  const c = cross3(nA, nB);
  const d = dot3(nA, nB);
  const rad = Math.atan2(len3(c), d);
  let deg = (rad * 180) / Math.PI;
  if (deg > 90 && deg < 180) {
    // Keep acute/obtuse orientation consistent for display (e.g. 60, 90, 120)
    return Math.round(deg * 10) / 10;
  }
  return Math.round(deg * 10) / 10;
}

/**
 * Closest segment overlap between two 3D line segments [a0, a1] and [b0, b1].
 * Returns null if not collinear/close enough or overlap < minLength.
 */
function matchEdgeSegments3D(
  a0: Vec3,
  a1: Vec3,
  b0: Vec3,
  b1: Vec3,
  maxDist: number,
  minOverlap: number
): { start3D: Vec3; end3D: Vec3; length: number } | null {
  const dirA = sub3(a1, a0);
  const lenA = len3(dirA);
  const dirB = sub3(b1, b0);
  const lenB = len3(dirB);
  if (lenA < minOverlap || lenB < minOverlap) return null;

  const uA = scale3(dirA, 1 / lenA);
  const uB = scale3(dirB, 1 / lenB);

  // Must be parallel (same or opposite direction)
  const parallelDot = Math.abs(dot3(uA, uB));
  if (parallelDot < 0.985) return null; // > ~10 deg off-parallel

  // Check perpendicular distance from b0 and b1 to line A
  const distB0 = len3(cross3(sub3(b0, a0), uA));
  const distB1 = len3(cross3(sub3(b1, a0), uA));
  if (distB0 > maxDist || distB1 > maxDist) return null;

  // Project b0, b1 onto uA relative to a0
  const tB0 = dot3(sub3(b0, a0), uA);
  const tB1 = dot3(sub3(b1, a0), uA);
  const bMin = Math.min(tB0, tB1);
  const bMax = Math.max(tB0, tB1);

  const ovMin = Math.max(0, bMin);
  const ovMax = Math.min(lenA, bMax);
  const ovLen = ovMax - ovMin;
  if (ovLen < minOverlap) return null;

  const start3D = add3(a0, scale3(uA, ovMin));
  const end3D = add3(a0, scale3(uA, ovMax));
  return { start3D, end3D, length: ovLen };
}

/**
 * Detects all valid interlocking seams (edge-to-edge at any angle, T-joints, and cross-laps)
 * across all visible panels in the multi-layer scene.
 */
export function detectAllSeams(
  panels: Panel[],
  thicknessMm: number
): SeamCandidate[] {
  const seams: SeamCandidate[] = [];
  const seenIds = new Set<string>();
  const edgeTol = Math.max(thicknessMm * 1.15, 6);
  const minSeamLen = Math.max(thicknessMm * 1.2, 12);

  for (let i = 0; i < panels.length; i++) {
    const pA = panels[i];
    const polyA = ensureCCW2D(pA.outline);
    const worldVertsA = polyA.map((pt) =>
      local2ToWorld3(pt, pA.origin, pA.uAxis, pA.vAxis)
    );

    for (let j = i + 1; j < panels.length; j++) {
      const pB = panels[j];
      const polyB = ensureCCW2D(pB.outline);
      const worldVertsB = polyB.map((pt) =>
        local2ToWorld3(pt, pB.origin, pB.uAxis, pB.vAxis)
      );

      // Skip nearly coplanar panels
      const crossN = cross3(pA.normal, pB.normal);
      const sinTheta = len3(crossN);
      if (sinTheta < 0.08) continue; // < ~4.6 deg coplanar

      const angleDeg = computeDihedralAngleDeg(pA.normal, pB.normal);
      let foundEdgePair = false;

      // 1. Edge-to-Edge Seams (supports any angle 5° to 175°)
      for (let eA = 0; eA < worldVertsA.length; eA++) {
        const a0 = worldVertsA[eA];
        const a1 = worldVertsA[(eA + 1) % worldVertsA.length];
        for (let eB = 0; eB < worldVertsB.length; eB++) {
          const b0 = worldVertsB[eB];
          const b1 = worldVertsB[(eB + 1) % worldVertsB.length];

          const match = matchEdgeSegments3D(
            a0,
            a1,
            b0,
            b1,
            edgeTol,
            minSeamLen
          );
          if (match) {
            foundEdgePair = true;
            const seamId = `edge__${pA.id}__${eA}__${pB.id}__${eB}`;
            if (!seenIds.has(seamId)) {
              seenIds.add(seamId);
              seams.push({
                id: seamId,
                panelAId: pA.id,
                panelBId: pB.id,
                start3D: match.start3D,
                end3D: match.end3D,
                length: match.length,
                angleDeg,
                seamType: 'edge-to-edge',
                edgeIndexA: eA,
                edgeIndexB: eB,
              });
            }
          }
        }
      }

      if (foundEdgePair) continue;

      // 2. T-Joint Detection: Edge of A lying on interior plane of B (or vice versa)
      const checkTJoint = (
        edgePanel: Panel,
        edgeVerts: Vec3[],
        facePanel: Panel,
        facePoly: Vec2[],
        edgeIsA: boolean
      ): boolean => {
        let added = false;
        for (let e = 0; e < edgeVerts.length; e++) {
          const w0 = edgeVerts[e];
          const w1 = edgeVerts[(e + 1) % edgeVerts.length];
          const d0 = Math.abs(
            signedDistanceToPlane(w0, facePanel.origin, facePanel.normal)
          );
          const d1 = Math.abs(
            signedDistanceToPlane(w1, facePanel.origin, facePanel.normal)
          );
          if (d0 > edgeTol || d1 > edgeTol) continue;

          const l0 = world3ToLocal2(
            w0,
            facePanel.origin,
            facePanel.uAxis,
            facePanel.vAxis
          );
          const l1 = world3ToLocal2(
            w1,
            facePanel.origin,
            facePanel.uAxis,
            facePanel.vAxis
          );
          const edgeVec = { x: l1.x - l0.x, y: l1.y - l0.y };
          const edgeLen = Math.hypot(edgeVec.x, edgeVec.y);
          if (edgeLen < minSeamLen) continue;

          const dir2 = { x: edgeVec.x / edgeLen, y: edgeVec.y / edgeLen };
          const intervals = clipLineAgainstPolygon2D(l0, dir2, facePoly);
          for (const [t0, t1] of intervals) {
            const c0 = Math.max(0, t0);
            const c1 = Math.min(edgeLen, t1);
            if (c1 - c0 < minSeamLen) continue;

            const pStart2 = { x: l0.x + dir2.x * c0, y: l0.y + dir2.y * c0 };
            const pEnd2 = { x: l0.x + dir2.x * c1, y: l0.y + dir2.y * c1 };
            const start3D = local2ToWorld3(
              pStart2,
              facePanel.origin,
              facePanel.uAxis,
              facePanel.vAxis
            );
            const end3D = local2ToWorld3(
              pEnd2,
              facePanel.origin,
              facePanel.uAxis,
              facePanel.vAxis
            );
            const mid2 = {
              x: (pStart2.x + pEnd2.x) * 0.5,
              y: (pStart2.y + pEnd2.y) * 0.5,
            };
            if (!pointInPolygon2D(mid2, facePoly)) continue;

            const seamId = edgeIsA
              ? `tjoint__${edgePanel.id}__${e}__${facePanel.id}`
              : `tjoint__${edgePanel.id}__${e}__${facePanel.id}`;
            if (!seenIds.has(seamId)) {
              seenIds.add(seamId);
              seams.push({
                id: seamId,
                panelAId: edgePanel.id, // Edge panel gets tabs
                panelBId: facePanel.id, // Face panel gets mortise slots
                start3D,
                end3D,
                length: c1 - c0,
                angleDeg,
                seamType: 't-joint',
                edgeIndexA: e,
                edgeIndexB: -1,
              });
              added = true;
            }
          }
        }
        return added;
      };

      const tA = checkTJoint(pA, worldVertsA, pB, polyB, true);
      const tB = checkTJoint(pB, worldVertsB, pA, polyA, false);
      if (tA || tB) continue;

      // 3. Cross-Lap Intersection: Plane A intersects Plane B inside both polygons
      const lineDir = norm3(crossN);
      // Find a point P0 on the intersection line of Plane A and Plane B
      // Solve nA . P = nA . oA, nB . P = nB . oB, lineDir . P = 0
      const dA = dot3(pA.normal, pA.origin);
      const dB = dot3(pB.normal, pB.origin);
      const nAnB = dot3(pA.normal, pB.normal);
      const denom = 1 - nAnB * nAnB;
      if (Math.abs(denom) < 1e-4) continue;
      const cA = (dA - dB * nAnB) / denom;
      const cB = (dB - dA * nAnB) / denom;
      const p0 = add3(scale3(pA.normal, cA), scale3(pB.normal, cB));

      // Project line (p0 + t * lineDir) onto both panels
      const lA0 = world3ToLocal2(p0, pA.origin, pA.uAxis, pA.vAxis);
      const lA1 = world3ToLocal2(add3(p0, lineDir), pA.origin, pA.uAxis, pA.vAxis);
      const dirA2 = { x: lA1.x - lA0.x, y: lA1.y - lA0.y };
      const intA = clipLineAgainstPolygon2D(lA0, dirA2, polyA);

      const lB0 = world3ToLocal2(p0, pB.origin, pB.uAxis, pB.vAxis);
      const lB1 = world3ToLocal2(add3(p0, lineDir), pB.origin, pB.uAxis, pB.vAxis);
      const dirB2 = { x: lB1.x - lB0.x, y: lB1.y - lB0.y };
      const intB = clipLineAgainstPolygon2D(lB0, dirB2, polyB);

      for (const [aStart, aEnd] of intA) {
        for (const [bStart, bEnd] of intB) {
          const ov0 = Math.max(aStart, bStart);
          const ov1 = Math.min(aEnd, bEnd);
          if (ov1 - ov0 >= minSeamLen) {
            const start3D = add3(p0, scale3(lineDir, ov0));
            const end3D = add3(p0, scale3(lineDir, ov1));
            const seamId = `cross__${pA.id}__${pB.id}__${Math.round(ov0)}`;
            if (!seenIds.has(seamId)) {
              seenIds.add(seamId);
              seams.push({
                id: seamId,
                panelAId: pA.id,
                panelBId: pB.id,
                start3D,
                end3D,
                length: ov1 - ov0,
                angleDeg,
                seamType: 'cross-lap',
                edgeIndexA: -1,
                edgeIndexB: -1,
              });
            }
          }
        }
      }
    }
  }

  return seams;
}

/**
 * Generates complementary interlocking 2D boundary modifications and interior slots
 * for every panel, honoring thickness (1-20mm), kerf, and arbitrary dihedral angles.
 */
export function buildAllJointedPanels(
  panels: Panel[],
  layers: Layer[],
  seams: SeamCandidate[],
  joints: FingerJointConfig[],
  thicknessMm: number,
  kerfMm: number
): JointedPanel2D[] {
  const layerMap = new Map(layers.map((l) => [l.id, l]));
  const seamMap = new Map(seams.map((s) => [s.id, s]));
  const panelMap = new Map(panels.map((p) => [p.id, p]));

  return panels.map((panel) => {
    const layer = layerMap.get(panel.layerId);
    const basePoly = ensureCCW2D(panel.outline);
    const holes: Vec2[][] = panel.holes.map((h) => [...h]);

    // Collect joints affecting this panel
    const panelJoints = joints.filter(
      (j) => j.panelAId === panel.id || j.panelBId === panel.id
    );

    // Build modified outline edge-by-edge
    const newOutline: Vec2[] = [];

    for (let eIdx = 0; eIdx < basePoly.length; eIdx++) {
      const p0 = basePoly[eIdx];
      const p1 = basePoly[(eIdx + 1) % basePoly.length];
      const edgeVec = { x: p1.x - p0.x, y: p1.y - p0.y };
      const edgeLen = Math.hypot(edgeVec.x, edgeVec.y);
      if (edgeLen < 1e-4) continue;

      const tHat = { x: edgeVec.x / edgeLen, y: edgeVec.y / edgeLen };
      // Outward normal for CCW polygon
      const oHat = { x: tHat.y, y: -tHat.x };

      // Check if an edge-to-edge or T-joint edge attaches to this edge
      let matchedJoint: FingerJointConfig | null = null;
      let matchedSeam: SeamCandidate | null = null;
      let isPanelA = true;

      for (const j of panelJoints) {
        const s = seamMap.get(j.seamId);
        if (!s) continue;
        if (s.seamType === 'edge-to-edge') {
          if (s.panelAId === panel.id && s.edgeIndexA === eIdx) {
            matchedJoint = j;
            matchedSeam = s;
            isPanelA = true;
            break;
          }
          if (s.panelBId === panel.id && s.edgeIndexB === eIdx) {
            matchedJoint = j;
            matchedSeam = s;
            isPanelA = false;
            break;
          }
        } else if (s.seamType === 't-joint') {
          if (s.panelAId === panel.id && s.edgeIndexA === eIdx) {
            matchedJoint = j;
            matchedSeam = s;
            isPanelA = true;
            break;
          }
        }
      }

      if (!matchedJoint || !matchedSeam) {
        newOutline.push(p0);
        continue;
      }

      // Map seam 3D [start3D, end3D] onto local edge [0, edgeLen]
      const s0Local = world3ToLocal2(
        matchedSeam.start3D,
        panel.origin,
        panel.uAxis,
        panel.vAxis
      );
      const s1Local = world3ToLocal2(
        matchedSeam.end3D,
        panel.origin,
        panel.uAxis,
        panel.vAxis
      );
      const proj0 = (s0Local.x - p0.x) * tHat.x + (s0Local.y - p0.y) * tHat.y;
      const proj1 = (s1Local.x - p0.x) * tHat.x + (s1Local.y - p0.y) * tHat.y;
      const sStart = Math.max(0, Math.min(proj0, proj1));
      const sEnd = Math.min(edgeLen, Math.max(proj0, proj1));
      const span = sEnd - sStart;

      if (span < Math.max(thicknessMm * 1.1, 10)) {
        newOutline.push(p0);
        continue;
      }

      const sinTheta = Math.max(
        Math.sin((matchedSeam.angleDeg * Math.PI) / 180),
        0.4
      );
      // Half-thickness engagement depth adjusted for any angle!
      const halfDepth = Math.min(thicknessMm / (2 * sinTheta), thicknessMm * 1.4);

      const pad = Math.min(span * 0.08, Math.max(thicknessMm * 0.65, 2.5));
      const uStart = sStart + pad;
      const uEnd = sEnd - pad;
      const uLen = uEnd - uStart;

      const count = Math.max(2, Math.min(24, Math.round(matchedJoint.fingerCount)));
      const totalSegs = count * 2;
      const segLen = uLen / totalSegs;

      const startWithTab = isPanelA ? !matchedJoint.invertOrder : matchedJoint.invertOrder;

      const pushEdgePoint = (s: number, offsetOut: number) => {
        newOutline.push({
          x: p0.x + tHat.x * s + oHat.x * offsetOut,
          y: p0.y + tHat.y * s + oHat.y * offsetOut,
        });
      };

      // Corner start vertex
      newOutline.push(p0);

      if (matchedSeam.seamType === 'edge-to-edge') {
        // Recess corner shoulder by -halfDepth so adjacent corner joints never collide
        if (sStart > 0.5) {
          pushEdgePoint(sStart, 0);
        }
        pushEdgePoint(sStart, -halfDepth);
        pushEdgePoint(uStart, -halfDepth);

        for (let k = 0; k < totalSegs; k++) {
          const isTab = k % 2 === 0 ? startWithTab : !startWithTab;
          const d = isTab ? halfDepth : -halfDepth;
          // Apply kerf compensation: widen tabs slightly, narrow slots slightly
          const kComp = isTab ? kerfMm * 0.5 : -kerfMm * 0.5;
          const segA = uStart + k * segLen - (k > 0 ? kComp : 0);
          const segB = uStart + (k + 1) * segLen + (k < totalSegs - 1 ? kComp : 0);
          const clampedA = Math.max(uStart, Math.min(uEnd, segA));
          const clampedB = Math.max(uStart, Math.min(uEnd, segB));

          pushEdgePoint(clampedA, d);
          pushEdgePoint(clampedB, d);
        }

        pushEdgePoint(uEnd, -halfDepth);
        pushEdgePoint(sEnd, -halfDepth);
        if (sEnd < edgeLen - 0.5) {
          pushEdgePoint(sEnd, 0);
        }
      } else {
        // T-Joint edge on Panel A: base stays flush at -halfDepth (near face of Panel B),
        // tabs protrude to +halfDepth (far face of Panel B)
        if (sStart > 0.5) {
          pushEdgePoint(sStart, 0);
        }
        pushEdgePoint(sStart, -halfDepth);
        pushEdgePoint(uStart, -halfDepth);

        for (let k = 0; k < totalSegs; k++) {
          const isTab = k % 2 === 0;
          const d = isTab ? halfDepth : -halfDepth;
          const kComp = isTab ? kerfMm * 0.5 : -kerfMm * 0.5;
          const segA = uStart + k * segLen - (k > 0 ? kComp : 0);
          const segB = uStart + (k + 1) * segLen + (k < totalSegs - 1 ? kComp : 0);
          pushEdgePoint(Math.max(uStart, Math.min(uEnd, segA)), d);
          pushEdgePoint(Math.max(uStart, Math.min(uEnd, segB)), d);
        }

        pushEdgePoint(uEnd, -halfDepth);
        pushEdgePoint(sEnd, -halfDepth);
        if (sEnd < edgeLen - 0.5) {
          pushEdgePoint(sEnd, 0);
        }
      }
    }

    // Add interior Mortise Slots (for T-joints where this panel is Panel B)
    // and Cross-Lap Slots (for cross-lap joints)
    for (const j of panelJoints) {
      const s = seamMap.get(j.seamId);
      if (!s) continue;

      if (s.seamType === 't-joint' && s.panelBId === panel.id) {
        const l0 = world3ToLocal2(s.start3D, panel.origin, panel.uAxis, panel.vAxis);
        const l1 = world3ToLocal2(s.end3D, panel.origin, panel.uAxis, panel.vAxis);
        const dx = l1.x - l0.x;
        const dy = l1.y - l0.y;
        const span = Math.hypot(dx, dy);
        if (span < 10) continue;

        const dir = { x: dx / span, y: dy / span };
        const perp = { x: -dir.y, y: dir.x };
        const sinTheta = Math.max(Math.sin((s.angleDeg * Math.PI) / 180), 0.4);
        const slotHalfW = Math.max((thicknessMm / sinTheta - kerfMm) * 0.5, 0.4);

        const pad = Math.min(span * 0.08, Math.max(thicknessMm * 0.65, 2.5));
        const uStart = pad;
        const uEnd = span - pad;
        const uLen = uEnd - uStart;
        const count = Math.max(2, Math.min(24, Math.round(j.fingerCount)));
        const totalSegs = count * 2;
        const segLen = uLen / totalSegs;

        for (let k = 0; k < totalSegs; k++) {
          if (k % 2 !== 0) continue; // Match tabs of Panel A
          const a = uStart + k * segLen + kerfMm * 0.25;
          const b = uStart + (k + 1) * segLen - kerfMm * 0.25;
          if (b - a < 1) continue;

          const c0 = { x: l0.x + dir.x * a, y: l0.y + dir.y * a };
          const c1 = { x: l0.x + dir.x * b, y: l0.y + dir.y * b };
          holes.push([
            { x: c0.x - perp.x * slotHalfW, y: c0.y - perp.y * slotHalfW },
            { x: c1.x - perp.x * slotHalfW, y: c1.y - perp.y * slotHalfW },
            { x: c1.x + perp.x * slotHalfW, y: c1.y + perp.y * slotHalfW },
            { x: c0.x + perp.x * slotHalfW, y: c0.y + perp.y * slotHalfW },
          ]);
        }
      } else if (s.seamType === 'cross-lap') {
        const l0 = world3ToLocal2(s.start3D, panel.origin, panel.uAxis, panel.vAxis);
        const l1 = world3ToLocal2(s.end3D, panel.origin, panel.uAxis, panel.vAxis);
        const dx = l1.x - l0.x;
        const dy = l1.y - l0.y;
        const span = Math.hypot(dx, dy);
        if (span < 10) continue;

        const dir = { x: dx / span, y: dy / span };
        const perp = { x: -dir.y, y: dir.x };
        const sinTheta = Math.max(Math.sin((s.angleDeg * Math.PI) / 180), 0.4);
        const slotHalfW = Math.max((thicknessMm / sinTheta - kerfMm) * 0.5, 0.4);

        const isA = s.panelAId === panel.id;
        const count = Math.max(2, Math.min(24, Math.round(j.fingerCount)));
        const segLen = span / (count * 2);

        for (let k = 0; k < count * 2; k++) {
          const active = isA ? k % 2 === 0 : k % 2 === 1;
          if (!active) continue;
          const a = k * segLen + 0.2;
          const b = (k + 1) * segLen - 0.2;
          if (b - a < 1) continue;
          const c0 = { x: l0.x + dir.x * a, y: l0.y + dir.y * a };
          const c1 = { x: l0.x + dir.x * b, y: l0.y + dir.y * b };
          holes.push([
            { x: c0.x - perp.x * slotHalfW, y: c0.y - perp.y * slotHalfW },
            { x: c1.x - perp.x * slotHalfW, y: c1.y - perp.y * slotHalfW },
            { x: c1.x + perp.x * slotHalfW, y: c1.y + perp.y * slotHalfW },
            { x: c0.x + perp.x * slotHalfW, y: c0.y + perp.y * slotHalfW },
          ]);
        }
      }
    }

    // Deduplicate consecutive identical points so Three.js ExtrudeGeometry stays pristine
    const cleanOutline: Vec2[] = [];
    for (const pt of newOutline) {
      const prev = cleanOutline[cleanOutline.length - 1];
      if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 0.05) {
        cleanOutline.push(pt);
      }
    }
    if (cleanOutline.length > 2) {
      const first = cleanOutline[0];
      const last = cleanOutline[cleanOutline.length - 1];
      if (Math.hypot(first.x - last.x, first.y - last.y) < 0.05) {
        cleanOutline.pop();
      }
    }

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of cleanOutline) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }

    let cutLengthMm = polygonPerimeter2D(cleanOutline);
    for (const h of holes) {
      cutLengthMm += polygonPerimeter2D(h);
    }

    // Check panelMap to avoid unused var warning if needed
    void panelMap;

    return {
      panelId: panel.id,
      name: panel.name,
      layerId: panel.layerId,
      layerColor: layer?.color ?? '#F59E0B',
      material: layer?.material ?? 'birch',
      outline: cleanOutline,
      holes,
      width: Number.isFinite(maxX - minX) ? maxX - minX : 0,
      height: Number.isFinite(maxY - minY) ? maxY - minY : 0,
      areaMm2: Math.abs(polygonSignedArea2D(cleanOutline)),
      cutLengthMm,
    };
  });
}

/**
 * Helper to create a rectangular panel centered at origin with width & height.
 */
export function makeRectPanel(
  id: string,
  name: string,
  layerId: string,
  origin: Vec3,
  uAxis: Vec3,
  vAxis: Vec3,
  width: number,
  height: number,
  holes: Vec2[][] = []
): Panel {
  const normal = norm3(cross3(uAxis, vAxis));
  const hw = width * 0.5;
  const hh = height * 0.5;
  return {
    id,
    name,
    layerId,
    origin,
    uAxis: norm3(uAxis),
    vAxis: norm3(vAxis),
    normal,
    outline: [
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh },
    ],
    holes,
  };
}

/**
 * Helper to extrude any closed 2D polygon on XZ ground plane (Hew3D Push-Pull style!)
 * into a base panel + side panels for every edge (optionally tilted!).
 */
export function extrudePolygonToPanels(
  polyXZ: Vec2[],
  heightMm: number,
  layerId: string,
  namePrefix: string,
  includeTop = false,
  tiltDeg = 0
): Panel[] {
  const ccw = ensureCCW2D(polyXZ);
  const panels: Panel[] = [];

  // Base panel on XZ plane (Y = 0)
  panels.push({
    id: `${namePrefix}_base_${Date.now().toString(36)}`,
    name: `${namePrefix} - القاعدة`,
    layerId,
    origin: { x: 0, y: 0, z: 0 },
    uAxis: { x: 1, y: 0, z: 0 },
    vAxis: { x: 0, y: 0, z: -1 },
    normal: { x: 0, y: 1, z: 0 },
    outline: ccw.map((p) => ({ x: p.x, y: -p.y })),
    holes: [],
  });

  const tiltRad = (tiltDeg * Math.PI) / 180;
  const wallSlopeLen = heightMm / Math.max(Math.cos(tiltRad), 0.3);

  for (let i = 0; i < ccw.length; i++) {
    const a = ccw[i];
    const b = ccw[(i + 1) % ccw.length];
    const dx = b.x - a.x;
    const dz = b.y - a.y;
    const edgeLen = Math.hypot(dx, dz);
    if (edgeLen < 5) continue;

    const uAxis = norm3({ x: dx, y: 0, z: dz });
    const outwardXZ = norm3({ x: dz, y: 0, z: -dx }); // outward for CCW in XZ? Wait: +Z is down in 2D if y=z
    const upTilted = norm3({
      x: -outwardXZ.x * Math.sin(tiltRad),
      y: Math.cos(tiltRad),
      z: -outwardXZ.z * Math.sin(tiltRad),
    });
    const basis = buildBasisFromNormal(cross3(uAxis, upTilted), uAxis);

    const midBase = {
      x: (a.x + b.x) * 0.5,
      y: 0,
      z: (a.y + b.y) * 0.5,
    };
    const origin = add3(midBase, scale3(basis.vAxis, wallSlopeLen * 0.5));

    panels.push(
      makeRectPanel(
        `${namePrefix}_wall_${i}_${Date.now().toString(36)}`,
        `${namePrefix} - جدار ${i + 1}`,
        layerId,
        origin,
        basis.uAxis,
        basis.vAxis,
        edgeLen,
        wallSlopeLen
      )
    );
  }

  if (includeTop && tiltDeg === 0) {
    panels.push({
      id: `${namePrefix}_top_${Date.now().toString(36)}`,
      name: `${namePrefix} - الغطاء العلوي`,
      layerId,
      origin: { x: 0, y: heightMm, z: 0 },
      uAxis: { x: 1, y: 0, z: 0 },
      vAxis: { x: 0, y: 0, z: -1 },
      normal: { x: 0, y: 1, z: 0 },
      outline: ccw.map((p) => ({ x: p.x, y: -p.y })),
      holes: [],
    });
  }

  return panels;
}
