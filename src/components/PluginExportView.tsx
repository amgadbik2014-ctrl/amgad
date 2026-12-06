import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Download,
  FileArchive,
  Play,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import { HewImportResult, importHew3DFile, ImportUnit } from '../engine/hewImporter';
import { HEW_PLUGIN_BACKGROUND_JS } from '../plugin/files/backgroundScript';
import { HEW_PLUGIN_MANIFEST_JSON } from '../plugin/files/manifest';
import { HEW_PLUGIN_UI_HTML, HEW_PLUGIN_UI_JS } from '../plugin/files/pluginUi';
import {
  buildHewPluginPackageBytes,
  PluginVerificationReport,
  verifyHewPlugin,
} from '../plugin/verifyPlugin';

interface PluginExportViewProps {
  onBackTo3D: () => void;
  onImportedModel?: (result: HewImportResult) => void;
}

function downloadBlob(filename: string, data: Uint8Array | string, mime: string) {
  const blob =
    typeof data === 'string'
      ? new Blob([data], { type: mime })
      : new Blob([new Uint8Array(data)], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const PluginExportView: React.FC<PluginExportViewProps> = ({
  onBackTo3D,
  onImportedModel,
}) => {
  const [report, setReport] = useState<PluginVerificationReport | null>(null);
  const [runningTest, setRunningTest] = useState(false);
  const [activeFileTab, setActiveFileTab] = useState<'manifest' | 'background' | 'html' | 'pagejs'>('manifest');

  // Direct bridge importer state (app.hew3d.com -> .hew / .glb / .stl -> HewLaser 3D)
  const [importUnit, setImportUnit] = useState<ImportUnit>('auto');
  const [collapseSolidWalls, setCollapseSolidWalls] = useState<boolean>(true);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [importing, setImporting] = useState<boolean>(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const runVerification = async () => {
    setRunningTest(true);
    try {
      const res = await verifyHewPlugin();
      setReport(res);
    } finally {
      setRunningTest(false);
    }
  };

  useEffect(() => {
    void runVerification();
  }, []);

  const handleDownloadHewPlugin = () => {
    const bytes = buildHewPluginPackageBytes();
    downloadBlob('hewlaser-toolkit-1.0.0.hewplugin', bytes, 'application/octet-stream');
  };

  const handleFileChosen = async (file: File) => {
    setImporting(true);
    setImportError(null);
    try {
      const result = await importHew3DFile(file, {
        unit: importUnit,
        collapseSolidWalls,
      });
      if (result.panels.length === 0) {
        setImportError('لم يتم العثور على وجوه مستوية صالحة للقطع داخل هذا الملف.');
        return;
      }
      onImportedModel?.(result);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'تعذر قراءة الملف.');
    } finally {
      setImporting(false);
    }
  };

  const filePreviewMap = {
    manifest: { filename: 'hew-plugin.json', content: HEW_PLUGIN_MANIFEST_JSON },
    background: { filename: 'dist/background.js', content: HEW_PLUGIN_BACKGROUND_JS },
    html: { filename: 'ui/index.html', content: HEW_PLUGIN_UI_HTML },
    pagejs: { filename: 'ui/page.js', content: HEW_PLUGIN_UI_JS },
  };

  const currentFile = filePreviewMap[activeFileTab];

  return (
    <div className="w-full h-full overflow-y-auto bg-[#0D1117] text-[#E6EDF3] p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header & Primary Actions */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-white/10">
          <div>
            <h1 className="text-xl font-bold text-slate-100">
              الربط مع Hew3D: الإضافة الرسمية + استيراد ملفات app.hew3d.com مباشرة
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              مراجعة محققة لطريقة تشغيل إضافة <span className="font-mono-num text-amber-400">.hewplugin</span>، مع البديل الفوري الذي يعمل مع <span className="font-mono-num text-emerald-400">app.hew3d.com</span> اليوم بدون أي تثبيت.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={onBackTo3D}
              className="px-4 py-2 rounded-lg bg-[#1A202C] hover:bg-[#242C3D] border border-white/10 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
            >
              فتح المحاكي التفاعلي 3D
            </button>
            <button
              onClick={handleDownloadHewPlugin}
              className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap"
            >
              <FileArchive className="w-4 h-4" />
              <span>تحميل الإضافة (.hewplugin)</span>
            </button>
          </div>
        </div>

        {/* Verified Notice + Instant Zero-Setup Alternative (app.hew3d.com Direct File Bridge) */}
        <section className="rounded-xl bg-[#111923] border border-emerald-500/35 p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl">
              <div className="flex items-center gap-2 text-emerald-300 text-sm font-bold">
                <Upload className="w-4 h-4" />
                <span>البديل العملي الفوري: ارسم على app.hew3d.com واستورد الملف هنا فوراً</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                بما أن النسخة العامة الحالية من <span className="font-mono-num text-slate-100">app.hew3d.com</span> (وكذلك <span className="font-mono-num text-slate-100">beta.hew3d.com</span> حالياً) لا تفعل تبويب الإضافات، يمكنك الرسم بحرية في <span className="font-mono-num text-sky-300">app.hew3d.com</span> ثم حفظ ملف <span className="font-mono-num text-amber-300">.hew</span> (أو تصدير <span className="font-mono-num text-amber-300">.glb</span> / <span className="font-mono-num text-amber-300">.stl</span>) وإسقاطه هنا لتحويل كل وجوهه إلى ألواح مع تحديد السماكة <span className="font-mono-num">1–20 mm</span> والتعشيق بكل الزوايا والفرد لليزر.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5 text-slate-300">
                <span>وحدة الملف:</span>
                <select
                  value={importUnit}
                  onChange={(e) => setImportUnit(e.target.value as ImportUnit)}
                  className="px-2 py-1 rounded bg-[#0D1117] border border-white/15 text-slate-100 text-xs"
                >
                  <option value="auto">تلقائي (معيار Hew)</option>
                  <option value="mm">مليمتر (mm)</option>
                  <option value="cm">سنتيمتر (cm)</option>
                  <option value="m">متر (m)</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={collapseSolidWalls}
                  onChange={(e) => setCollapseSolidWalls(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>توحيد الجدران المزدوجة السماكة</span>
              </label>
            </div>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void handleFileChosen(f);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`cursor-pointer rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
              isDragging
                ? 'border-emerald-400 bg-emerald-500/10'
                : 'border-white/15 hover:border-emerald-400/60 bg-[#0D1117]/70'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".hew,.glb,.gltf,.stl"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFileChosen(f);
                e.target.value = '';
              }}
            />
            <div className="text-sm font-semibold text-slate-100">
              {importing
                ? 'جاري تحليل الهندسة واستخراج الألواح المستوية...'
                : 'اسحب ملف (.hew / .glb / .stl) المحفوظ من app.hew3d.com هنا أو اضغط للاختيار'}
            </div>
            <div className="text-xs text-slate-400 mt-1">
              يدعم استخلاص الطبقات والزوايا الحقيقية تلقائياً (حتى لو كان المجسم مضغوطاً أو مائلاً)
            </div>
          </div>

          {importError && (
            <div className="p-3 rounded-lg bg-red-950/70 border border-red-500/40 text-xs text-red-200">
              {importError}
            </div>
          )}
        </section>

        {/* Two-Column Grid: Verification Tests + Corrected Plugin Installation Guide */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Verification Suite */}
          <section className="rounded-xl bg-[#141922] border border-white/10 p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
                <h2 className="text-sm font-bold text-slate-100">
                  التحقق التلقائي من حزمة الإضافة
                </h2>
              </div>
              <button
                onClick={runVerification}
                disabled={runningTest}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E2532] hover:bg-[#283244] border border-white/10 text-xs text-sky-300 transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{runningTest ? 'جاري الفحص...' : 'إعادة الاختبار'}</span>
              </button>
            </div>

            {report && (
              <div className="space-y-2.5">
                {report.checks.map((chk, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-[#0D1117] border border-white/10 flex items-start gap-2.5"
                  >
                    {chk.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100">{chk.name}</div>
                      <div className="text-xs text-slate-400 mt-0.5">{chk.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Verified Step-by-Step Installation & Usage Instructions */}
          <section className="rounded-xl bg-[#141922] border border-white/10 p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-100">
              طريقتان محققتان لتشغيل الإضافة (.hewplugin) داخل Hew3D
            </h2>

            <div className="p-3 rounded-lg bg-sky-500/10 border border-sky-500/30 space-y-1.5 text-xs text-slate-200 leading-relaxed">
              <div className="font-bold text-sky-300">
                الطريقة 1 (الأسرع — على المتصفح بدون أي تحميل من GitHub):
              </div>
              <div>
                افتح نسخة المعاينة الرسمية على الويب:{' '}
                <span className="font-mono-num text-amber-300 select-all">
                  https://preview.hew3d.com/
                </span>{' '}
                (تم التحقق من وجود نظام الإضافات مفعّلاً فيها، بخلاف <span className="font-mono-num">app.hew3d.com</span> و <span className="font-mono-num">beta.hew3d.com</span>).
              </div>
            </div>

            <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-1.5 text-xs text-slate-200 leading-relaxed">
              <div className="flex items-center gap-1.5 font-bold text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>الطريقة 2 (تثبيت نسخة سطح المكتب Pre-release — روابط مباشرة):</span>
              </div>
              <p className="text-[11px] text-amber-100/90">
                إصدارات Pre-release تكون أسفل صفحة <span className="font-mono-num">Releases</span> (وليس في الصندوق الأول). كما أن <span className="font-mono-num">v1.5.0-pre.4</span> بدون مثبّت ويندوز، لذا استخدم الروابط المباشرة:
              </p>
              <div className="space-y-1 font-mono-num text-[11px] pt-1" dir="ltr">
                <div className="text-slate-300">
                  Windows x64 (v1.5.0-pre.3):{' '}
                  <span className="text-sky-300 select-all break-all">
                    https://github.com/hew3d/hew/releases/download/v1.5.0-pre.3/Hew_1.5.0-pre.3_x64-setup.exe
                  </span>
                </div>
                <div className="text-slate-300">
                  macOS Universal (v1.5.0-pre.4):{' '}
                  <span className="text-sky-300 select-all break-all">
                    https://github.com/hew3d/hew/releases/download/v1.5.0-pre.4/Hew_1.5.0-pre.4_universal.dmg
                  </span>
                </div>
              </div>
            </div>

            <ol className="space-y-2 text-xs text-slate-300 leading-relaxed list-decimal list-inside">
              <li>
                في <span className="font-mono-num text-sky-300">preview.hew3d.com</span> أو نسخة سطح المكتب أعلاه، اضغط أيقونة الترس أقصى يمين الشريط العلوي لفتح <strong className="text-slate-100">Settings</strong>.
              </li>
              <li>
                انتقل لقسم <strong className="text-slate-100">Preview</strong> وفعّل مفتاح <strong className="text-amber-300">Plugins</strong> (قد يطلب إعادة تحميل الصفحة).
              </li>
              <li>
                افتح تبويب <strong className="text-slate-100">Plugins</strong> واضغط <strong className="text-slate-100">Install…</strong> ثم اختر ملف <span className="font-mono-num text-amber-300">hewlaser-toolkit-1.0.0.hewplugin</span> (أو <strong className="text-slate-100">From folder…</strong> / <strong className="text-slate-100">Developer mode ← Developer folder…</strong>).
              </li>
              <li>
                عند ظهور <span className="font-mono-num text-slate-100">Turn on this plugin?</span> اضغط <strong className="text-emerald-300">Turn On</strong>، ثم افتح <strong className="text-slate-100">Tools ← أدوات الليزر والتعشيق</strong>.
              </li>
            </ol>

            <div className="pt-3 border-t border-white/10">
              <div className="text-xs font-semibold text-slate-300 mb-2">
                تحميل ملفات الإضافة منفردة (لوضع المطور <span className="font-mono-num">Developer folder…</span>):
              </div>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ['hew-plugin.json', HEW_PLUGIN_MANIFEST_JSON, 'application/json'],
                    ['background.js', HEW_PLUGIN_BACKGROUND_JS, 'application/javascript'],
                    ['index.html', HEW_PLUGIN_UI_HTML, 'text/html'],
                    ['page.js', HEW_PLUGIN_UI_JS, 'application/javascript'],
                  ] as const
                ).map(([fname, content, mime]) => (
                  <button
                    key={fname}
                    onClick={() => downloadBlob(fname, content, mime)}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1A202C] hover:bg-[#242C3D] border border-white/10 text-xs font-mono-num text-slate-200"
                  >
                    <Download className="w-3 h-3 text-amber-400" />
                    <span>{fname}</span>
                  </button>
                ))}
              </div>
            </div>
          </section>
        </div>

        {/* Code Inspector */}
        <section className="rounded-xl bg-[#141922] border border-white/10 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/10">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-100">
              <Code2 className="w-4 h-4 text-sky-400" />
              <span>معاينة كود الإضافة الرسمي</span>
            </div>
            <div className="flex items-center gap-1 bg-[#0D1117] p-1 rounded-lg">
              {(
                [
                  ['manifest', 'hew-plugin.json'],
                  ['background', 'dist/background.js'],
                  ['html', 'ui/index.html'],
                  ['pagejs', 'ui/page.js'],
                ] as const
              ).map(([tab, label]) => (
                <button
                  key={tab}
                  onClick={() => setActiveFileTab(tab)}
                  className={`px-3 py-1 rounded text-xs font-mono-num transition-colors ${
                    activeFileTab === tab
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <pre className="p-4 text-xs font-mono-num text-slate-300 overflow-x-auto max-h-80 leading-relaxed" dir="ltr">
            {currentFile.content}
          </pre>
        </section>
      </div>
    </div>
  );
};
