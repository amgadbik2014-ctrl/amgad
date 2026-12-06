(function () {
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
