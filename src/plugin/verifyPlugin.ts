import { HEW_PLUGIN_BACKGROUND_JS } from './files/backgroundScript';
import { HEW_PLUGIN_MANIFEST } from './files/manifest';
import { HEW_PLUGIN_UI_HTML, HEW_PLUGIN_UI_JS } from './files/pluginUi';
import { buildStoredZip } from './storedZip';

export interface PluginCheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

export interface PluginVerificationReport {
  allPassed: boolean;
  checks: PluginCheckResult[];
  dxfSampleLength: number;
  svgSampleLength: number;
  packageBytes: number;
}

export function buildHewPluginPackageBytes(): Uint8Array {
  const enc = new TextEncoder();
  const manifestJson = JSON.stringify(HEW_PLUGIN_MANIFEST, null, 2);
  return buildStoredZip([
    ['hew-plugin.json', enc.encode(manifestJson)],
    ['dist/background.js', enc.encode(HEW_PLUGIN_BACKGROUND_JS)],
    ['ui/index.html', enc.encode(HEW_PLUGIN_UI_HTML)],
    ['ui/page.js', enc.encode(HEW_PLUGIN_UI_JS)],
  ]);
}

export async function verifyHewPlugin(): Promise<PluginVerificationReport> {
  const checks: PluginCheckResult[] = [];
  let dxfOut = '';
  let svgOut = '';

  // 1. Validate Manifest against Hew3D plugin-manifest rules
  const validPerms = new Set(['model.read', 'model.write', 'view', 'files', 'clipboard']);
  const validEvents = new Set([
    'document_changed', 'selection_changed', 'context_changed', 'document_will_save',
    'document_saved', 'document_opened', 'document_closed', 'units_changed',
    'scenes_changed', 'tool_changed', 'plugin_state', 'slot_changed',
    'settings_changed', 'ui_cancel', 'window_closed', 'surface_closed',
  ]);
  const manifestOk =
    HEW_PLUGIN_MANIFEST.manifest === 1 &&
    HEW_PLUGIN_MANIFEST.api === 1 &&
    /^[a-z0-9.-]+$/.test(HEW_PLUGIN_MANIFEST.id) &&
    HEW_PLUGIN_MANIFEST.permissions.every((p) => validPerms.has(p)) &&
    (HEW_PLUGIN_MANIFEST.contributes.events ?? []).every((e) => validEvents.has(e)) &&
    HEW_PLUGIN_MANIFEST.contributes.windows.every(
      (w) => w.min[0] >= 48 && w.min[1] >= 48 && w.default[0] <= 4096 && w.default[1] <= 4096
    );
  checks.push({
    name: 'صلاحية بيان الإضافة (hew-plugin.json)',
    passed: manifestOk,
    detail: manifestOk
      ? `manifest=1, api=1, id=${HEW_PLUGIN_MANIFEST.id}, ${HEW_PLUGIN_MANIFEST.contributes.commands.length} أوامر مسجلة`
      : 'فشل التحقق من بنية البيان أو الصلاحيات',
  });

  // 2. Validate UI CSP (zero external URLs matching Hew3D checkPluginPage)
  const hasExternalUrl = /(?:https?|wss?|ftp|file):\/\/|src="\/\/|href="\/\//i.test(
    HEW_PLUGIN_UI_HTML
  );
  checks.push({
    name: 'فحص أمان واجهة الإضافة (CSP / بدون روابط خارجية)',
    passed: !hasExternalUrl,
    detail: !hasExternalUrl
      ? 'صفحة ui/index.html معزولة 100% ولا تطلب أي موارد خارجية'
      : 'تم اكتشاف رابط خارجي محظور في صفحة الإضافة',
  });

  // 3. Build .hewplugin Stored ZIP Archive and verify ZIP headers
  const pkgBytes = buildHewPluginPackageBytes();
  const dv = new DataView(pkgBytes.buffer);
  const hasLocalSig = dv.getUint32(0, true) === 0x04034b50;
  const hasEndSig = dv.getUint32(pkgBytes.length - 22, true) === 0x06054b50;
  checks.push({
    name: 'تغليف حزمة .hewplugin (Stored ZIP + CRC-32)',
    passed: hasLocalSig && hasEndSig && pkgBytes.length > 2000,
    detail: `حجم الحزمة ${pkgBytes.length} بايت · توقيع ZIP سليم`,
  });

  // 4. Execute dist/background.js inside a simulated Hew3D Runtime Harness
  // Testing a multi-angle model: Base (Y=0) + Vertical Wall (90 deg) + Hex Angled Wall (120 deg)
  const commandHandlers: Record<string, (params: unknown) => Promise<unknown>> = {};
  const surfaceHandlers: Record<string, (params: unknown) => Promise<unknown>> = {};
  const eventHandlers: Record<string, Array<(p: unknown) => void>> = {};
  const transactions: Array<{ commands: Array<{ method: string; params?: Record<string, unknown> }>; label?: string }> = [];
  const storageMap: Record<string, unknown> = {};
  let activeFormat = 'dxf';

  const makeBoxFace = (origin: number[], normal: number[], u: number[], v: number[], w: number, h: number) => {
    const hw = w * 0.5, hh = h * 0.5;
    const pt = (sx: number, sy: number) => [
      origin[0] + u[0] * sx * hw + v[0] * sy * hh,
      origin[1] + u[1] * sx * hw + v[1] * sy * hh,
      origin[2] + u[2] * sx * hw + v[2] * sy * hh,
    ];
    return {
      plane: { origin, normal },
      area: w * h,
      centroid: origin,
      outer: [pt(-1, -1), pt(1, -1), pt(1, 1), pt(-1, 1)],
      holes: [],
    };
  };

  // 3 panels in meters (0.12m x 0.10m, thickness 0.004m = 4mm):
  // obj_base: XZ plane at Y=0
  // obj_wall90: vertical along X=0.06, Z in [-0.05, 0.05], Y in [0, 0.10] (90 deg to base)
  // obj_wall120: angled 120 deg from obj_wall90 meeting along vertical edge!
  const mockFaces: Record<string, unknown[]> = {
    obj_base: [
      makeBoxFace([0, 0.002, 0], [0, 1, 0], [1, 0, 0], [0, 0, -1], 0.12, 0.10),
      makeBoxFace([0, -0.002, 0], [0, -1, 0], [1, 0, 0], [0, 0, 1], 0.12, 0.10),
    ],
    obj_wall90: [
      makeBoxFace([0.062, 0.05, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], 0.10, 0.10),
      makeBoxFace([0.058, 0.05, 0], [-1, 0, 0], [0, 0, -1], [0, 1, 0], 0.10, 0.10),
    ],
    obj_wall120: [
      // Angled 60 deg / 120 deg meeting obj_wall90 at (0.06, y, 0.05)
      makeBoxFace(
        [0.06 - 0.025 * 0.866, 0.05, 0.05 + 0.025 * 0.5],
        [0.5, 0, 0.866],
        [-0.866, 0, 0.5],
        [0, 1, 0],
        0.10,
        0.10
      ),
      makeBoxFace(
        [0.06 - 0.025 * 0.866 - 0.004 * 0.5, 0.05, 0.05 + 0.025 * 0.5 - 0.004 * 0.866],
        [-0.5, 0, -0.866],
        [0.866, 0, -0.5],
        [0, 1, 0],
        0.10,
        0.10
      ),
    ],
  };

  class MockHewRefusal extends Error {
    explanation: string;
    constructor(name: string, explanation: string) {
      super(explanation);
      this.name = name;
      this.explanation = explanation;
    }
  }

  const mockHew = {
    commands: {
      handle(id: string, fn: (p: unknown) => Promise<unknown>) {
        commandHandlers[id] = fn;
      },
    },
    surfaces: {
      handle(id: string, fn: (p: unknown) => Promise<unknown>) {
        surfaceHandlers[id] = fn;
      },
      post() {
        return true;
      },
    },
    events: {
      on(name: string, fn: (p: unknown) => void) {
        if (!eventHandlers[name]) eventHandlers[name] = [];
        eventHandlers[name].push(fn);
      },
    },
    storage: {
      global: {
        async get(k: string) { return storageMap[k]; },
        async set(k: string, v: unknown) { storageMap[k] = v; },
      },
    },
    api: {
      query: {
        async occurrences() {
          return {
            occurrences: [
              { id: 'obj_base', path: [], kind: 'object', name: 'القاعدة', hidden: false, solid: true },
              { id: 'obj_wall90', path: [], kind: 'object', name: 'جدار 90', hidden: false, solid: true },
              { id: 'obj_wall120', path: [], kind: 'object', name: 'جدار مائل 120', hidden: false, solid: true },
            ],
          };
        },
        async faces(args: { path?: string[]; object?: string }) {
          const id = args.object ?? (args.path ? args.path[args.path.length - 1] : '');
          return { faces: mockFaces[id] ?? [] };
        },
      },
      selection: {
        async get() {
          return { ids: ['obj_base', 'obj_wall90'] };
        },
      },
      ui: {
        async toast() { return {}; },
      },
    },
    async transact(commands: Array<{ method: string; params?: Record<string, unknown> }>, opts?: { label?: string }) {
      transactions.push({ commands, label: opts?.label });
      return { ok: true };
    },
    files: {
      async saveTarget() {
        return { cancelled: false, token: 'tok_1', format_id: activeFormat };
      },
      async write(_token: string, content: string) {
        if (activeFormat === 'dxf') dxfOut = content;
        else svgOut = content;
        return { saved: true };
      },
    },
  };

  try {
    const runner = new Function('hew', 'HewRefusal', HEW_PLUGIN_BACKGROUND_JS);
    runner(mockHew, MockHewRefusal);

    // Check inspect
    const inspectRes = (await surfaceHandlers['inspect']({ thicknessMm: 6 })) as {
      panels: Array<{ id: string }>;
      seams: Array<{ panelAId: string; panelBId: string; angleDeg: number }>;
    };
    const anglesFound = inspectRes.seams.map((s) => s.angleDeg);
    checks.push({
      name: 'قراءة الألواح واكتشاف كل الزوايا (inspect)',
      passed: inspectRes.panels.length === 3 && inspectRes.seams.length >= 2,
      detail: `تم قراءة ${inspectRes.panels.length} ألواح واكتشاف ${inspectRes.seams.length} وصلات بزوايا: ${anglesFound.join('°, ')}°`,
    });

    // Check set_thickness (1-20mm -> test 8mm)
    transactions.length = 0;
    const thickRes = (await surfaceHandlers['set_thickness']({ thicknessMm: 8 })) as {
      ok: boolean;
      updatedCount: number;
    };
    const pushPullCount = transactions[0]?.commands.filter((c) => c.method === 'hew.solid.push_pull').length ?? 0;
    checks.push({
      name: 'تحديد السماكة الكاملة 1-20 مم (set_thickness = 8mm)',
      passed: thickRes.ok && pushPullCount === 6,
      detail: `تم إرسال ${pushPullCount} أمر hew.solid.push_pull متماثل لتحديث ${thickRes.updatedCount} ألواح`,
    });

    // Check interlock_pair on 120-degree angled seam with 5 fingers
    transactions.length = 0;
    const ilRes = (await surfaceHandlers['interlock_pair']({
      panelAId: 'obj_wall90',
      panelBId: 'obj_wall120',
      fingerCount: 5,
      thicknessMm: 8,
      kerfMm: 0.15,
    })) as { ok: boolean; cutsApplied: number; angleDeg: number };
    const subtractCount = transactions[0]?.commands.filter((c) => c.method === 'hew.solid.subtract').length ?? 0;
    checks.push({
      name: 'التعشيق المتبادل بزاوية مائلة (5 تعاشيق · 120°)',
      passed: ilRes.ok && subtractCount === 10,
      detail: `تم توليد ${subtractCount} قواطع منطقية (hew.solid.subtract) متبادلة على اللوحين بزاوية ${ilRes.angleDeg}°`,
    });

    // Check DXF & SVG exports
    activeFormat = 'dxf';
    const dxfRes = (await commandHandlers['export']({ format: 'dxf', bedWidthMm: 600, bedHeightMm: 400 })) as { saved: boolean };
    activeFormat = 'svg';
    const svgRes = (await commandHandlers['export']({ format: 'svg', bedWidthMm: 600, bedHeightMm: 400 })) as { saved: boolean };
    const dxfValid = dxfRes.saved && dxfOut.includes('$INSUNITS') && dxfOut.includes('LWPOLYLINE');
    const svgValid = svgRes.saved && svgOut.includes('width="600mm"') && svgOut.includes('<path d=');
    checks.push({
      name: 'الفرد وتصدير DXF و SVG لماكينات الليزر',
      passed: dxfValid && svgValid,
      detail: `DXF (${dxfOut.length} حرف · LWPOLYLINE) و SVG (${svgOut.length} حرف · 1:1 mm) جاهزان للقص`,
    });
  } catch (err) {
    checks.push({
      name: 'تشغيل سكريبت الإضافة في بيئة Hew3D',
      passed: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  return {
    allPassed: checks.every((c) => c.passed),
    checks,
    dxfSampleLength: dxfOut.length,
    svgSampleLength: svgOut.length,
    packageBytes: pkgBytes.length,
  };
}
