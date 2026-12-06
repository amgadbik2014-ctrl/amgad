export const HEW_PLUGIN_BACKGROUND_JS = `// HewLaser Toolkit - Official Hew3D Plugin Background Worker
// Supports: 1-20mm global thickness, multi-angle interlocking between any two panels,
// live selection_changed tracking, and 2D unfolding to DXF & SVG for laser cutters.
(function () {
  'use strict';

  var DEFAULT_SETTINGS = {
    thicknessMm: 4,
    fingerCount: 5,
    kerfMm: 0.15,
    bedWidthMm: 600,
    bedHeightMm: 400,
    marginMm: 6,
    includeLabels: true,
  };

  function clamp(v, min, max, fallback) {
    if (typeof v !== 'number' || !isFinite(v)) return fallback;
    return Math.min(max, Math.max(min, v));
  }

  function vSub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function vAdd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function vScale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function vDot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function vCross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }
  function vLen(a) { return Math.hypot(a[0], a[1], a[2]); }
  function vNorm(a) {
    var l = vLen(a);
    return l < 1e-9 ? [0, 0, 1] : [a[0] / l, a[1] / l, a[2] / l];
  }

  function buildBasis(normal) {
    var n = vNorm(normal);
    var ref = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    var u = vNorm(vCross(ref, n));
    var v = vNorm(vCross(n, u));
    return { u: u, v: v, n: n };
  }

  function to2D(pt3, origin, basis) {
    var d = vSub(pt3, origin);
    return { x: vDot(d, basis.u), y: vDot(d, basis.v) };
  }

  function to3D(pt2, origin, basis) {
    return vAdd(origin, vAdd(vScale(basis.u, pt2.x), vScale(basis.v, pt2.y)));
  }

  function pointInPoly2D(p, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i].x, yi = poly[i].y;
      var xj = poly[j].x, yj = poly[j].y;
      var hit = (yi > p.y) !== (yj > p.y) && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-12) + xi;
      if (hit) inside = !inside;
    }
    return inside;
  }

  function clipLinePoly2D(p0, dir, poly) {
    var ts = [];
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i];
      var b = poly[(i + 1) % poly.length];
      var ex = b.x - a.x, ey = b.y - a.y;
      var denom = dir.x * ey - dir.y * ex;
      if (Math.abs(denom) < 1e-9) continue;
      var dx = a.x - p0.x, dy = a.y - p0.y;
      var t = (dx * ey - dy * ex) / denom;
      var u = (dx * dir.y - dy * dir.x) / denom;
      if (u >= -1e-4 && u <= 1 + 1e-4) ts.push(t);
    }
    ts.sort(function (a, b) { return a - b; });
    var unique = [];
    for (var k = 0; k < ts.length; k++) {
      if (unique.length === 0 || Math.abs(ts[k] - unique[unique.length - 1]) > 1e-5) {
        unique.push(ts[k]);
      }
    }
    var intervals = [];
    for (var m = 0; m + 1 < unique.length; m++) {
      var t0 = unique[m], t1 = unique[m + 1];
      if (t1 - t0 < 1e-4) continue;
      var tm = (t0 + t1) * 0.5;
      if (pointInPoly2D({ x: p0.x + dir.x * tm, y: p0.y + dir.y * tm }, poly)) {
        intervals.push([t0, t1]);
      }
    }
    return intervals;
  }

  function refusalOf(e) {
    var r = e && e.refusal;
    if (r && r.refusal) return r.refusal + ': ' + String(r.explanation || '').slice(0, 160);
    var named = e && e.name && e.name !== 'Error' ? e.name : 'error';
    return named + ': ' + String((e && (e.explanation || e.message)) || e).slice(0, 160);
  }

  async function loadSettings() {
    try {
      var saved = await hew.storage.global.get('laser_settings');
      return Object.assign({}, DEFAULT_SETTINGS, saved || {});
    } catch (_) {
      return Object.assign({}, DEFAULT_SETTINGS);
    }
  }

  async function saveSettings(partial) {
    var next = Object.assign({}, await loadSettings(), partial || {});
    try {
      await hew.storage.global.set('laser_settings', next);
    } catch (_) {
      // Ignore storage errors if document/permission limited
    }
    return next;
  }

  // Reads all visible solid/sheet objects and extracts their primary planar panel geometry.
  async function readModelPanels() {
    var occRes = await hew.api.query.occurrences({ include_hidden: false });
    var occs = occRes.occurrences || [];
    var panels = [];

    for (var i = 0; i < occs.length; i++) {
      var occ = occs[i];
      if (occ.kind !== 'object' || occ.hidden) continue;

      var path = (occ.path || []).concat([occ.id]);
      var facesRes = await hew.api.query.faces({ path: path });
      var faces = facesRes.faces || [];
      if (faces.length === 0) continue;

      // Primary face = largest planar area face
      var sorted = faces.slice().sort(function (a, b) { return (b.area || 0) - (a.area || 0); });
      var primary = sorted[0];
      if (!primary || !primary.plane || !primary.outer || primary.outer.length < 3) continue;

      var n1 = vNorm(primary.plane.normal);
      var opposing = null;
      var thicknessM = 0;

      for (var f = 1; f < sorted.length; f++) {
        var cand = sorted[f];
        if (!cand.plane) continue;
        var n2 = vNorm(cand.plane.normal);
        if (vDot(n1, n2) < -0.98) {
          var dist = Math.abs(vDot(vSub(cand.plane.origin, primary.plane.origin), n1));
          if (dist > 0.0002 && dist < 0.1) {
            opposing = cand;
            thicknessM = dist;
            break;
          }
        }
      }

      var midOrigin = opposing
        ? vAdd(primary.plane.origin, vScale(n1, -thicknessM * 0.5))
        : primary.plane.origin;

      var basis = buildBasis(n1);
      var poly2D = primary.outer.map(function (pt) { return to2D(pt, midOrigin, basis); });
      var holes2D = (primary.holes || []).map(function (h) {
        return h.map(function (pt) { return to2D(pt, midOrigin, basis); });
      });

      panels.push({
        id: occ.id,
        path: path,
        name: String(occ.name || ('Panel ' + (panels.length + 1))),
        isSolid: occ.solid !== false,
        thicknessM: thicknessM,
        thicknessMm: Math.round(thicknessM * 10000) / 10,
        midOrigin: midOrigin,
        basis: basis,
        primaryFace: primary,
        opposingFace: opposing,
        poly2D: poly2D,
        holes2D: holes2D,
      });
    }
    return panels;
  }

  // Detects all seams between any two panels at any angle (5 deg - 175 deg) in meters.
  function detectSeams(panels, defaultThicknessM) {
    var seams = [];
    var minSeamLen = Math.max(defaultThicknessM * 1.2, 0.01);

    for (var i = 0; i < panels.length; i++) {
      var a = panels[i];
      for (var j = i + 1; j < panels.length; j++) {
        var b = panels[j];
        var crossN = vCross(a.basis.n, b.basis.n);
        var sinTheta = vLen(crossN);
        if (sinTheta < 0.08) continue; // Coplanar

        var cosTheta = vDot(a.basis.n, b.basis.n);
        var angleDeg = Math.round(((Math.atan2(sinTheta, cosTheta) * 180) / Math.PI) * 10) / 10;

        // Plane-plane intersection line: P(t) = p0 + t * lineDir
        var lineDir = vNorm(crossN);
        var dA = vDot(a.basis.n, a.midOrigin);
        var dB = vDot(b.basis.n, b.midOrigin);
        var denom = 1 - cosTheta * cosTheta;
        if (Math.abs(denom) < 1e-6) continue;

        var cA = (dA - dB * cosTheta) / denom;
        var cB = (dB - dA * cosTheta) / denom;
        var p0 = vAdd(vScale(a.basis.n, cA), vScale(b.basis.n, cB));

        // Expand slightly by half thickness to catch touching butt edges cleanly
        var expandM = Math.max(a.thicknessM, b.thicknessM, defaultThicknessM) * 0.65;
        var padPoly = function (poly, cx, cy, amt) {
          return poly.map(function (pt) {
            var dx = pt.x - cx, dy = pt.y - cy;
            var l = Math.hypot(dx, dy) || 1;
            return { x: pt.x + (dx / l) * amt, y: pt.y + (dy / l) * amt };
          });
        };

        var centA = a.poly2D.reduce(function (acc, p) { return { x: acc.x + p.x / a.poly2D.length, y: acc.y + p.y / a.poly2D.length }; }, { x: 0, y: 0 });
        var centB = b.poly2D.reduce(function (acc, p) { return { x: acc.x + p.x / b.poly2D.length, y: acc.y + p.y / b.poly2D.length }; }, { x: 0, y: 0 });

        var polyAExp = padPoly(a.poly2D, centA.x, centA.y, expandM);
        var polyBExp = padPoly(b.poly2D, centB.x, centB.y, expandM);

        var lA0 = to2D(p0, a.midOrigin, a.basis);
        var lA1 = to2D(vAdd(p0, lineDir), a.midOrigin, a.basis);
        var dirA2 = { x: lA1.x - lA0.x, y: lA1.y - lA0.y };
        var intA = clipLinePoly2D(lA0, dirA2, polyAExp);

        var lB0 = to2D(p0, b.midOrigin, b.basis);
        var lB1 = to2D(vAdd(p0, lineDir), b.midOrigin, b.basis);
        var dirB2 = { x: lB1.x - lB0.x, y: lB1.y - lB0.y };
        var intB = clipLinePoly2D(lB0, dirB2, polyBExp);

        for (var ia = 0; ia < intA.length; ia++) {
          for (var ib = 0; ib < intB.length; ib++) {
            var ov0 = Math.max(intA[ia][0], intB[ib][0]);
            var ov1 = Math.min(intA[ia][1], intB[ib][1]);
            if (ov1 - ov0 >= minSeamLen) {
              var s3 = vAdd(p0, vScale(lineDir, ov0));
              var e3 = vAdd(p0, vScale(lineDir, ov1));
              seams.push({
                id: a.id + '__' + b.id + '__' + seams.length,
                panelAId: a.id,
                panelBId: b.id,
                panelAName: a.name,
                panelBName: b.name,
                start3D: s3,
                end3D: e3,
                lengthM: ov1 - ov0,
                lengthMm: Math.round((ov1 - ov0) * 10000) / 10,
                angleDeg: angleDeg,
              });
            }
          }
        }
      }
    }
    return seams;
  }

  // Generates complementary 3D boolean cutter prisms for hew.solid.subtract along a seam.
  function buildInterlockSubtractCommands(panelA, panelB, seam, fingerCount, thicknessM, kerfM, invertOrder) {
    var cmds = [];
    var seamVec = vSub(seam.end3D, seam.start3D);
    var seamLen = vLen(seamVec);
    if (seamLen < 0.008) return cmds;

    var dHat = vScale(seamVec, 1 / seamLen);
    var sinTheta = Math.max(Math.sin((seam.angleDeg * Math.PI) / 180), 0.35);

    var pad = Math.min(seamLen * 0.08, Math.max(thicknessM * 0.65, 0.0025));
    var usableLen = seamLen - pad * 2;
    if (usableLen < 0.004) return cmds;

    var count = clamp(Math.round(fingerCount), 2, 24, 5);
    var totalSegs = count * 2;
    var segLen = usableLen / totalSegs;

    // Cross-section perpendicular to seam inside each panel plane
    var perpA = vNorm(vCross(panelA.basis.n, dHat));
    var perpB = vNorm(vCross(panelB.basis.n, dHat));

    var halfCutA = Math.min((thicknessM / sinTheta) * 0.85, thicknessM * 1.6);
    var halfCutB = Math.min((thicknessM / sinTheta) * 0.85, thicknessM * 1.6);
    var extrudeA = Math.max(panelA.thicknessM || thicknessM, thicknessM) * 2.2;
    var extrudeB = Math.max(panelB.thicknessM || thicknessM, thicknessM) * 2.2;

    for (var k = 0; k < totalSegs; k++) {
      var cutPanelA = invertOrder ? (k % 2 === 0) : (k % 2 === 1);
      var s0 = pad + k * segLen + kerfM * 0.25;
      var s1 = pad + (k + 1) * segLen - kerfM * 0.25;
      if (s1 - s0 < 0.0005) continue;

      var pA3 = vAdd(seam.start3D, vScale(dHat, s0));
      var pB3 = vAdd(seam.start3D, vScale(dHat, s1));

      if (cutPanelA) {
        var oA = vAdd(panelA.midOrigin, vScale(panelA.basis.n, -extrudeA * 0.5));
        // Project pA3, pB3 onto plane of oA
        var proj = function (pt) {
          var dist = vDot(vSub(pt, oA), panelA.basis.n);
          return vSub(pt, vScale(panelA.basis.n, dist));
        };
        var q0 = proj(pA3), q1 = proj(pB3);
        var loopA = [
          vAdd(q0, vScale(perpA, -halfCutA)),
          vAdd(q1, vScale(perpA, -halfCutA)),
          vAdd(q1, vScale(perpA, halfCutA)),
          vAdd(q0, vScale(perpA, halfCutA)),
        ];
        cmds.push({
          method: 'hew.solid.subtract',
          params: {
            a: panelA.id,
            b: {
              prism: {
                plane: { origin: oA, normal: panelA.basis.n },
                loops: [loopA],
                distance: extrudeA,
              },
            },
          },
        });
      } else {
        var oB = vAdd(panelB.midOrigin, vScale(panelB.basis.n, -extrudeB * 0.5));
        var projB = function (pt) {
          var dist = vDot(vSub(pt, oB), panelB.basis.n);
          return vSub(pt, vScale(panelB.basis.n, dist));
        };
        var r0 = projB(pA3), r1 = projB(pB3);
        var loopB = [
          vAdd(r0, vScale(perpB, -halfCutB)),
          vAdd(r1, vScale(perpB, -halfCutB)),
          vAdd(r1, vScale(perpB, halfCutB)),
          vAdd(r0, vScale(perpB, halfCutB)),
        ];
        cmds.push({
          method: 'hew.solid.subtract',
          params: {
            a: panelB.id,
            b: {
              prism: {
                plane: { origin: oB, normal: panelB.basis.n },
                loops: [loopB],
                distance: extrudeB,
              },
            },
          },
        });
      }
    }
    return cmds;
  }

  // Unfolds and shelf-packs all panels into millimeters onto a flat laser bed.
  function nestPanelsMm(panels, bedW, bedH, marginMm) {
    var prepared = panels.map(function (p) {
      var ptsMm = p.poly2D.map(function (pt) { return { x: pt.x * 1000, y: pt.y * 1000 }; });
      var holesMm = p.holes2D.map(function (h) {
        return h.map(function (pt) { return { x: pt.x * 1000, y: pt.y * 1000 }; });
      });
      var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      ptsMm.forEach(function (pt) {
        if (pt.x < minX) minX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y > maxY) maxY = pt.y;
      });
      var normPts = ptsMm.map(function (pt) { return { x: pt.x - minX, y: pt.y - minY }; });
      var normHoles = holesMm.map(function (h) {
        return h.map(function (pt) { return { x: pt.x - minX, y: pt.y - minY }; });
      });
      return {
        id: p.id,
        name: p.name,
        width: maxX - minX,
        height: maxY - minY,
        outline: normPts,
        holes: normHoles,
      };
    });

    prepared.sort(function (a, b) { return b.height - a.height; });

    var cx = marginMm, cy = marginMm, rowH = 0;
    var totalCut = 0, totalArea = 0;
    var nested = [];

    for (var i = 0; i < prepared.length; i++) {
      var item = prepared[i];
      if (cx + item.width + marginMm > bedW && cx > marginMm) {
        cx = marginMm;
        cy += rowH + marginMm;
        rowH = 0;
      }
      var perim = 0;
      for (var k = 0; k < item.outline.length; k++) {
        var a = item.outline[k], b = item.outline[(k + 1) % item.outline.length];
        perim += Math.hypot(b.x - a.x, b.y - a.y);
      }
      totalCut += perim;
      totalArea += item.width * item.height;

      nested.push({
        id: item.id,
        name: item.name,
        x: cx,
        y: cy,
        width: item.width,
        height: item.height,
        outline: item.outline,
        holes: item.holes,
      });

      cx += item.width + marginMm;
      if (item.height > rowH) rowH = item.height;
    }

    return {
      parts: nested,
      bedWidthMm: bedW,
      bedHeightMm: bedH,
      totalCutLengthMm: Math.round(totalCut * 10) / 10,
      utilizationPct: Math.min(100, Math.round((totalArea / Math.max(bedW * bedH, 1)) * 1000) / 10),
    };
  }

  function buildDXF(parts, bedW, bedH, includeLabels) {
    var out = [];
    function put(c, v) { out.push(String(c), String(v)); }
    put(0, 'SECTION'); put(2, 'HEADER');
    put(9, '$ACADVER'); put(1, 'AC1015');
    put(9, '$INSUNITS'); put(70, 4);
    put(9, '$MEASUREMENT'); put(70, 1);
    put(0, 'ENDSEC');
    put(0, 'SECTION'); put(2, 'TABLES');
    put(0, 'TABLE'); put(2, 'LAYER'); put(70, 3);
    [['CUT', 1], ['INNER_CUT', 5], ['ENGRAVE', 3]].forEach(function (l) {
      put(0, 'LAYER'); put(2, l[0]); put(70, 0); put(62, l[1]); put(6, 'CONTINUOUS');
    });
    put(0, 'ENDTAB'); put(0, 'ENDSEC');
    put(0, 'SECTION'); put(2, 'ENTITIES');

    function poly(pts, ox, oy, layer) {
      if (pts.length < 3) return;
      put(0, 'LWPOLYLINE'); put(8, layer); put(90, pts.length); put(70, 1);
      for (var i = 0; i < pts.length; i++) {
        put(10, (ox + pts[i].x).toFixed(3));
        put(20, (bedH - (oy + pts[i].y)).toFixed(3));
      }
    }

    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      poly(p.outline, p.x, p.y, 'CUT');
      for (var h = 0; h < p.holes.length; h++) poly(p.holes[h], p.x, p.y, 'INNER_CUT');
      if (includeLabels) {
        var tx = (p.x + p.width * 0.5).toFixed(2);
        var ty = (bedH - (p.y + p.height * 0.5)).toFixed(2);
        put(0, 'TEXT'); put(8, 'ENGRAVE');
        put(10, tx); put(20, ty); put(30, '0.0'); put(40, '4.5');
        put(1, 'P' + (i + 1) + ': ' + p.name);
      }
    }
    put(0, 'ENDSEC'); put(0, 'EOF');
    return out.join('\\n');
  }

  function buildSVG(parts, bedW, bedH, includeLabels) {
    function pathOf(pts, ox, oy) {
      return pts.map(function (pt, idx) {
        return (idx === 0 ? 'M' : 'L') + (ox + pt.x).toFixed(3) + ',' + (oy + pt.y).toFixed(3);
      }).join(' ') + ' Z';
    }
    var rows = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + bedW + 'mm" height="' + bedH + 'mm" viewBox="0 0 ' + bedW + ' ' + bedH + '">',
      '  <rect x="0" y="0" width="' + bedW + '" height="' + bedH + '" fill="none" stroke="#888" stroke-width="0.2" stroke-dasharray="2,2" />',
    ];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      for (var h = 0; h < p.holes.length; h++) {
        rows.push('  <path d="' + pathOf(p.holes[h], p.x, p.y) + '" fill="none" stroke="#0066FF" stroke-width="0.2" />');
      }
      rows.push('  <path d="' + pathOf(p.outline, p.x, p.y) + '" fill="none" stroke="#FF0000" stroke-width="0.2" />');
      if (includeLabels) {
        rows.push('  <text x="' + (p.x + p.width * 0.5).toFixed(2) + '" y="' + (p.y + p.height * 0.5).toFixed(2) + '" fill="#00AA44" font-size="4.5" text-anchor="middle">P' + (i + 1) + ' - ' + p.name + '</text>');
      }
    }
    rows.push('</svg>');
    return rows.join('\\n');
  }

  async function inspectModel(thicknessMm) {
    var settings = await loadSettings();
    var tMm = clamp(thicknessMm, 1, 20, settings.thicknessMm);
    var panels = await readModelPanels();
    var seams = detectSeams(panels, tMm * 0.001);
    var sel = await hew.api.selection.get({});
    var selectedIds = sel.ids || [];
    var selectionSeamId = null;

    if (selectedIds.length >= 2) {
      for (var s = 0; s < seams.length; s++) {
        var sm = seams[s];
        if (
          (selectedIds.indexOf(sm.panelAId) >= 0 && selectedIds.indexOf(sm.panelBId) >= 0)
        ) {
          selectionSeamId = sm.id;
          break;
        }
      }
    }

    return {
      panels: panels.map(function (p) {
        return { id: p.id, name: p.name, isSolid: p.isSolid, thicknessMm: p.thicknessMm };
      }),
      seams: seams,
      selectedIds: selectedIds,
      selectionSeamId: selectionSeamId,
    };
  }

  async function applyThickness(thicknessMm) {
    var tMm = clamp(thicknessMm, 1, 20, 4);
    await saveSettings({ thicknessMm: tMm });
    var targetM = tMm * 0.001;
    var panels = await readModelPanels();
    var cmds = [];

    for (var i = 0; i < panels.length; i++) {
      var p = panels[i];
      if (!p.isSolid) {
        cmds.push({
          method: 'hew.solid.thicken',
          params: { object: p.id, distance: targetM, centered: true },
        });
      } else if (p.opposingFace) {
        var delta = (targetM - p.thicknessM) * 0.5;
        if (Math.abs(delta) > 0.00005) {
          cmds.push({
            method: 'hew.solid.push_pull',
            params: { face: { object: p.id, at: p.primaryFace.centroid }, distance: delta },
          });
          cmds.push({
            method: 'hew.solid.push_pull',
            params: { face: { object: p.id, at: p.opposingFace.centroid }, distance: delta },
          });
        }
      }
    }

    if (cmds.length > 0) {
      await hew.transact(cmds, { label: 'Set Laser Thickness ' + tMm + 'mm' });
    }
    try {
      await hew.api.ui.toast({ kind: 'info', text: 'تم تطبيق السماكة ' + tMm + ' مم — أداة التعشيق جاهزة للعمل' });
    } catch (_) {}
    return { ok: true, updatedCount: panels.length, thicknessMm: tMm, message: 'Applied ' + tMm + 'mm' };
  }

  async function applyInterlockPair(params) {
    var settings = await loadSettings();
    var tMm = clamp(params.thicknessMm, 1, 20, settings.thicknessMm);
    var fCount = clamp(Math.round(params.fingerCount || settings.fingerCount), 2, 24, 5);
    var kerfMm = clamp(params.kerfMm, 0, 0.5, settings.kerfMm);
    await saveSettings({ thicknessMm: tMm, fingerCount: fCount, kerfMm: kerfMm });

    var panels = await readModelPanels();
    var seams = detectSeams(panels, tMm * 0.001);
    var pA = panels.find(function (p) { return p.id === params.panelAId; });
    var pB = panels.find(function (p) { return p.id === params.panelBId; });
    if (!pA || !pB) throw new HewRefusal('unknown_entity', 'Selected panels were not found.');

    var seam = seams.find(function (s) {
      return (s.panelAId === pA.id && s.panelBId === pB.id) || (s.panelAId === pB.id && s.panelBId === pA.id);
    });
    if (!seam) throw new HewRefusal('no_intersection', 'No valid shared seam between the two selected panels.');

    var first = seam.panelAId === pA.id ? pA : pB;
    var second = seam.panelAId === pA.id ? pB : pA;
    var cmds = buildInterlockSubtractCommands(
      first,
      second,
      seam,
      fCount,
      tMm * 0.001,
      kerfMm * 0.001,
      Boolean(params.invertOrder)
    );

    if (cmds.length > 0) {
      await hew.transact(cmds, { label: 'Interlock ' + first.name + ' & ' + second.name });
    }
    try {
      await hew.api.ui.toast({ kind: 'info', text: 'تم عمل ' + fCount + ' تعشيقات متبادلة (زاوية ' + seam.angleDeg + '°)' });
    } catch (_) {}

    return { ok: true, cutsApplied: cmds.length, angleDeg: seam.angleDeg, message: 'Interlocked at ' + seam.angleDeg + '°' };
  }

  async function applyInterlockAll(params) {
    var settings = await loadSettings();
    var tMm = clamp(params.thicknessMm, 1, 20, settings.thicknessMm);
    var fCount = clamp(Math.round(params.fingerCount || settings.fingerCount), 2, 24, 5);
    var kerfMm = clamp(params.kerfMm, 0, 0.5, settings.kerfMm);
    await saveSettings({ thicknessMm: tMm, fingerCount: fCount, kerfMm: kerfMm });

    var panels = await readModelPanels();
    var seams = detectSeams(panels, tMm * 0.001);
    var map = {};
    panels.forEach(function (p) { map[p.id] = p; });

    var cmds = [];
    for (var i = 0; i < seams.length; i++) {
      var s = seams[i];
      var sub = buildInterlockSubtractCommands(map[s.panelAId], map[s.panelBId], s, fCount, tMm * 0.001, kerfMm * 0.001, false);
      for (var c = 0; c < sub.length; c++) cmds.push(sub[c]);
    }
    if (cmds.length > 0) {
      await hew.transact(cmds, { label: 'Auto-Interlock All Seams' });
    }
    return { ok: true, seamsProcessed: seams.length, cutsApplied: cmds.length, message: 'All seams interlocked' };
  }

  async function runExport(params) {
    var settings = await loadSettings();
    var format = params && params.format === 'svg' ? 'svg' : 'dxf';
    var bedW = clamp(params && params.bedWidthMm, 100, 3000, settings.bedWidthMm);
    var bedH = clamp(params && params.bedHeightMm, 100, 3000, settings.bedHeightMm);
    var margin = clamp(params && params.marginMm, 1, 50, settings.marginMm);
    var labels = params && typeof params.includeLabels === 'boolean' ? params.includeLabels : settings.includeLabels;

    var target = await hew.files.saveTarget({
      suggested_name: 'hewlaser-cut.' + format,
      formats: format === 'svg' ? ['svg', 'dxf'] : ['dxf', 'svg'],
    });
    if (target.cancelled) return { cancelled: true, saved: false };

    var panels = await readModelPanels();
    var nested = nestPanelsMm(panels, bedW, bedH, margin);
    var content = target.format_id === 'svg'
      ? buildSVG(nested.parts, bedW, bedH, labels)
      : buildDXF(nested.parts, bedW, bedH, labels);

    try {
      await hew.files.write(target.token, content);
      return { cancelled: false, saved: true, format_id: target.format_id, parts: nested.parts.length };
    } catch (e) {
      return { cancelled: false, saved: false, refusal: refusalOf(e) };
    }
  }

  // Register Commands
  hew.commands.handle('inspect', async function (p) { return inspectModel(p && p.thicknessMm); });
  hew.commands.handle('set_thickness', async function (p) { return applyThickness(p && p.thicknessMm); });
  hew.commands.handle('interlock_pair', async function (p) { return applyInterlockPair(p || {}); });
  hew.commands.handle('interlock_all', async function (p) { return applyInterlockAll(p || {}); });
  hew.commands.handle('interlock_selected', async function () {
    var sel = await hew.api.selection.get({});
    if (!sel.ids || sel.ids.length < 2) {
      throw new HewRefusal('selection_required', 'Select two intersecting panels in Hew3D first.');
    }
    var s = await loadSettings();
    return applyInterlockPair({
      panelAId: sel.ids[0],
      panelBId: sel.ids[1],
      fingerCount: s.fingerCount,
      thicknessMm: s.thicknessMm,
      kerfMm: s.kerfMm,
    });
  });
  hew.commands.handle('unfold_preview', async function (p) {
    var s = await loadSettings();
    var bedW = clamp(p && p.bedWidthMm, 100, 3000, s.bedWidthMm);
    var bedH = clamp(p && p.bedHeightMm, 100, 3000, s.bedHeightMm);
    var margin = clamp(p && p.marginMm, 1, 50, s.marginMm);
    var panels = await readModelPanels();
    return nestPanelsMm(panels, bedW, bedH, margin);
  });
  hew.commands.handle('export', async function (p) { return runExport(p || {}); });

  // Register Window Surface RPC Handlers
  hew.surfaces.handle('inspect', async function (p) { return inspectModel(p && p.thicknessMm); });
  hew.surfaces.handle('set_thickness', async function (p) { return applyThickness(p && p.thicknessMm); });
  hew.surfaces.handle('interlock_pair', async function (p) { return applyInterlockPair(p || {}); });
  hew.surfaces.handle('interlock_all', async function (p) { return applyInterlockAll(p || {}); });
  hew.surfaces.handle('unfold_preview', async function (p) {
    var s = await loadSettings();
    var bedW = clamp(p && p.bedWidthMm, 100, 3000, s.bedWidthMm);
    var bedH = clamp(p && p.bedHeightMm, 100, 3000, s.bedHeightMm);
    var margin = clamp(p && p.marginMm, 1, 50, s.marginMm);
    var panels = await readModelPanels();
    return nestPanelsMm(panels, bedW, bedH, margin);
  });
  hew.surfaces.handle('export', async function (p) { return runExport(p || {}); });

  // Forward live selection & model edits to the open plugin window
  hew.events.on('selection_changed', function () {
    hew.surfaces.post('main', 'selection_changed', {});
  });
  hew.events.on('document_changed', function () {
    hew.surfaces.post('main', 'document_changed', {});
  });
})();
`;
