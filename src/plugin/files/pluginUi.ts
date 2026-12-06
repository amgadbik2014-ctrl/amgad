export const HEW_PLUGIN_UI_HTML = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>أدوات الليزر والتعشيق - HewLaser</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 12px;
      font: 13px/1.45 var(--hew-font, system-ui, -apple-system, sans-serif);
      color: var(--hew-text, #e6edf3);
      background: var(--hew-surface, #141922);
    }
    .section {
      padding: 10px 12px;
      border: 1px solid var(--hew-border-hairline, rgba(255,255,255,0.12));
      border-radius: 8px;
      margin-bottom: 10px;
    }
    .title {
      font-weight: 700;
      font-size: 13px;
      margin: 0 0 8px 0;
      color: var(--hew-text, #f1f5f9);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .muted {
      color: var(--hew-text-muted, #94a3b8);
      font-size: 12px;
    }
    .mono {
      font-family: ui-monospace, SFMono-Regular, monospace;
      font-variant-numeric: tabular-nums;
      direction: ltr;
    }
    input[type="range"] { flex: 1; min-width: 120px; accent-color: #f59e0b; }
    input[type="number"], select {
      padding: 4px 8px;
      border-radius: 6px;
      border: 1px solid var(--hew-border-hairline, rgba(255,255,255,0.18));
      background: var(--hew-surface-sunken, #0d1117);
      color: inherit;
      font-size: 12px;
    }
    .seams {
      max-height: 150px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-top: 8px;
    }
    .seam-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 8px;
      border-radius: 6px;
      border: 1px solid var(--hew-border-hairline, rgba(255,255,255,0.1));
      font-size: 12px;
    }
    .seam-item.active {
      border-color: #f59e0b;
      background: rgba(245, 158, 11, 0.12);
    }
    #preview-wrap {
      margin-top: 8px;
      border: 1px solid var(--hew-border-hairline, rgba(255,255,255,0.12));
      border-radius: 6px;
      background: #0a0e14;
      padding: 6px;
      height: 170px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    #preview-svg { width: 100%; height: 100%; }
    #status {
      min-height: 1.4em;
      font-size: 12px;
      margin-top: 6px;
      color: #fbbf24;
    }
  </style>
</head>
<body>
  <div class="section">
    <h3 class="title">1. تحديد سماكة الشكل بالكامل (1 - 20 مم)</h3>
    <div class="row">
      <input id="thickness-range" type="range" min="1" max="20" step="0.5" value="4" />
      <input id="thickness-num" class="mono" type="number" min="1" max="20" step="0.5" value="4" style="width:68px" />
      <span class="muted">مم</span>
      <hew-button id="apply-thickness" variant="primary">تطبيق السماكة</hew-button>
    </div>
  </div>

  <div id="interlock-section" class="section">
    <h3 class="title">2. أداة التعشيق المباشر (لكل الزوايا والدرجات)</h3>
    <div class="row">
      <label class="muted">عدد التعشيقات:</label>
      <input id="finger-count" class="mono" type="number" min="2" max="24" value="5" style="width:60px" />
      <label class="muted">تعويض الليزر:</label>
      <input id="kerf-mm" class="mono" type="number" min="0" max="0.5" step="0.05" value="0.15" style="width:64px" />
      <span class="muted">مم</span>
    </div>
    <div class="row" style="margin-top:8px">
      <hew-button id="interlock-selected" variant="primary">تعشيق اللوحين المحددين</hew-button>
      <hew-button id="interlock-all">تعشيق كل الزوايا</hew-button>
      <hew-button id="refresh">تحديث المشهد</hew-button>
    </div>
    <p id="selection-info" class="muted" style="margin:6px 0 0 0"></p>
    <div id="seams-list" class="seams"></div>
  </div>

  <div class="section">
    <h3 class="title">3. الفرد والتصدير لماكينات الليزر</h3>
    <div class="row">
      <label class="muted">مقاس الطاولة:</label>
      <select id="bed-size">
        <option value="400x300">400 × 300 مم</option>
        <option value="600x400" selected>600 × 400 مم</option>
        <option value="900x600">900 × 600 مم</option>
        <option value="1300x900">1300 × 900 مم</option>
      </select>
      <hew-button id="preview-unfold">معاينة الفرد</hew-button>
      <hew-button id="export-dxf" variant="primary">تصدير DXF</hew-button>
      <hew-button id="export-svg">تصدير SVG</hew-button>
    </div>
    <div id="preview-wrap">
      <svg id="preview-svg" viewBox="0 0 600 400"></svg>
    </div>
    <p id="unfold-stats" class="muted mono" style="margin:6px 0 0 0"></p>
  </div>

  <p id="status" role="status"></p>
  <script src="page.js"></script>
</body>
</html>
`;

export const HEW_PLUGIN_UI_JS = `(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function say(text) { $('status').textContent = text; }

  function bedDims() {
    var parts = String($('bed-size').value || '600x400').split('x');
    return { w: Number(parts[0]) || 600, h: Number(parts[1]) || 400 };
  }

  function currentThickness() {
    return Math.max(1, Math.min(20, Number($('thickness-num').value) || 4));
  }

  function currentFingers() {
    return Math.max(2, Math.min(24, Math.round(Number($('finger-count').value) || 5)));
  }

  function currentKerf() {
    return Math.max(0, Math.min(0.5, Number($('kerf-mm').value) || 0.15));
  }

  async function refreshInspect() {
    try {
      var res = await hew.background.call('inspect', { thicknessMm: currentThickness() });
      var selCount = (res.selectedIds || []).length;
      $('selection-info').textContent = selCount >= 2
        ? 'تم تحديد ' + selCount + ' ألواح في المشهد — اضغط "تعشيق اللوحين المحددين"'
        : 'محدد حالياً في المشهد: ' + selCount + ' · حدد أي لوحين متجاورين أو اختر وصلة من القائمة:';

      var list = $('seams-list');
      list.textContent = '';
      (res.seams || []).forEach(function (s) {
        var row = document.createElement('div');
        row.className = 'seam-item' + (s.id === res.selectionSeamId ? ' active' : '');

        var info = document.createElement('span');
        info.textContent = s.panelAName + ' ↔ ' + s.panelBName + ' (' + s.angleDeg + '° · ' + s.lengthMm + ' مم)';
        row.appendChild(info);

        var btn = document.createElement('hew-button');
        btn.textContent = 'تعشيق';
        btn.addEventListener('click', async function () {
          try {
            say('جاري تطبيق التعشيق...');
            var out = await hew.background.call('interlock_pair', {
              panelAId: s.panelAId,
              panelBId: s.panelBId,
              fingerCount: currentFingers(),
              thicknessMm: currentThickness(),
              kerfMm: currentKerf(),
            });
            say('تم تطبيق ' + currentFingers() + ' تعاشيق بزاوية ' + out.angleDeg + '°');
            await refreshInspect();
            await refreshUnfold();
          } catch (e) {
            say(String(e && (e.explanation || e.message) || e));
          }
        });
        row.appendChild(btn);
        list.appendChild(row);
      });
    } catch (e) {
      say(String(e && (e.explanation || e.message) || e));
    }
  }

  async function refreshUnfold() {
    try {
      var bed = bedDims();
      var data = await hew.background.call('unfold_preview', {
        bedWidthMm: bed.w,
        bedHeightMm: bed.h,
        marginMm: 6,
      });
      var svg = $('preview-svg');
      svg.setAttribute('viewBox', '-10 -10 ' + (bed.w + 20) + ' ' + (bed.h + 20));
      while (svg.firstChild) svg.removeChild(svg.firstChild);

      var ns = 'http://www.w3.org/2000/svg';
      var rect = document.createElementNS(ns, 'rect');
      rect.setAttribute('x', '0'); rect.setAttribute('y', '0');
      rect.setAttribute('width', String(bed.w)); rect.setAttribute('height', String(bed.h));
      rect.setAttribute('fill', 'none'); rect.setAttribute('stroke', '#334155');
      rect.setAttribute('stroke-dasharray', '6 4');
      svg.appendChild(rect);

      (data.parts || []).forEach(function (part) {
        var d = part.outline.map(function (pt, i) {
          return (i === 0 ? 'M' : 'L') + (part.x + pt.x).toFixed(2) + ',' + (part.y + pt.y).toFixed(2);
        }).join(' ') + ' Z';
        var path = document.createElementNS(ns, 'path');
        path.setAttribute('d', d);
        path.setAttribute('fill', 'rgba(245,158,11,0.12)');
        path.setAttribute('stroke', '#ef4444');
        path.setAttribute('stroke-width', '1');
        svg.appendChild(path);

        (part.holes || []).forEach(function (h) {
          var hd = h.map(function (pt, i) {
            return (i === 0 ? 'M' : 'L') + (part.x + pt.x).toFixed(2) + ',' + (part.y + pt.y).toFixed(2);
          }).join(' ') + ' Z';
          var hp = document.createElementNS(ns, 'path');
          hp.setAttribute('d', hd);
          hp.setAttribute('fill', '#0a0e14');
          hp.setAttribute('stroke', '#38bdf8');
          hp.setAttribute('stroke-width', '1');
          svg.appendChild(hp);
        });
      });

      $('unfold-stats').textContent =
        'القطع: ' + (data.parts || []).length +
        ' · طول القص: ' + data.totalCutLengthMm + ' mm' +
        ' · استغلال اللوح: ' + data.utilizationPct + '%';
    } catch (e) {
      say(String(e && (e.explanation || e.message) || e));
    }
  }

  $('thickness-range').addEventListener('input', function () {
    $('thickness-num').value = $('thickness-range').value;
  });
  $('thickness-num').addEventListener('input', function () {
    $('thickness-range').value = $('thickness-num').value;
  });

  $('apply-thickness').addEventListener('click', async function () {
    try {
      say('جاري تحديث السماكة وتجهيز التعاشيق...');
      await hew.background.call('set_thickness', { thicknessMm: currentThickness() });
      say('تم تطبيق سماكة ' + currentThickness() + ' مم — أداة التعشيق جاهزة');
      await refreshInspect();
      await refreshUnfold();
    } catch (e) {
      say(String(e && (e.explanation || e.message) || e));
    }
  });

  $('interlock-selected').addEventListener('click', async function () {
    try {
      var res = await hew.background.call('inspect', { thicknessMm: currentThickness() });
      if (!res.selectedIds || res.selectedIds.length < 2) {
        say('حدد لوحين متجاورين في مشهد Hew3D أولاً.');
        return;
      }
      var out = await hew.background.call('interlock_pair', {
        panelAId: res.selectedIds[0],
        panelBId: res.selectedIds[1],
        fingerCount: currentFingers(),
        thicknessMm: currentThickness(),
        kerfMm: currentKerf(),
      });
      say('تم التعشيق بنجاح بزاوية ' + out.angleDeg + '°');
      await refreshInspect();
      await refreshUnfold();
    } catch (e) {
      say(String(e && (e.explanation || e.message) || e));
    }
  });

  $('interlock-all').addEventListener('click', async function () {
    try {
      say('جاري تعشيق كل الوصلات والزوايا...');
      var out = await hew.background.call('interlock_all', {
        fingerCount: currentFingers(),
        thicknessMm: currentThickness(),
        kerfMm: currentKerf(),
      });
      say('تم تعشيق ' + out.seamsProcessed + ' وصلة (' + out.cutsApplied + ' قاطع)');
      await refreshInspect();
      await refreshUnfold();
    } catch (e) {
      say(String(e && (e.explanation || e.message) || e));
    }
  });

  $('refresh').addEventListener('click', refreshInspect);
  $('preview-unfold').addEventListener('click', refreshUnfold);

  async function doExport(format) {
    try {
      var bed = bedDims();
      var res = await hew.background.call('export', {
        format: format,
        bedWidthMm: bed.w,
        bedHeightMm: bed.h,
        marginMm: 6,
        includeLabels: true,
      });
      if (res.cancelled) say('تم إلغاء التصدير.');
      else if (res.saved) say('تم حفظ ملف ' + res.format_id.toUpperCase() + ' (' + res.parts + ' قطعة)');
      else say(res.refusal || 'تعذر حفظ الملف.');
    } catch (e) {
      say(String(e && (e.explanation || e.message) || e));
    }
  }

  $('export-dxf').addEventListener('click', function () { doExport('dxf'); });
  $('export-svg').addEventListener('click', function () { doExport('svg'); });

  hew.background.on('selection_changed', refreshInspect);
  hew.background.on('document_changed', function () {
    refreshInspect();
    refreshUnfold();
  });

  refreshInspect();
  refreshUnfold();
})();
`;
