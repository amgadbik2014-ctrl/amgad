import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, RotateCw, Sparkles } from 'lucide-react';
import { HewImportResult, importHew3DBuffer } from '../engine/hewImporter';

interface HewLiveEmbedViewProps {
  onModelExtracted: (result: HewImportResult) => void;
  onOpenSimulator: () => void;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binStr = atob(b64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes.buffer;
}

export const HewLiveEmbedView: React.FC<HewLiveEmbedViewProps> = ({
  onModelExtracted,
  onOpenSimulator,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [bridgeReady, setBridgeReady] = useState(false);
  const [loadPercent, setLoadPercent] = useState<number | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);

  useEffect(() => {
    const handleMessage = async (ev: MessageEvent) => {
      const data = ev.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'HEWLASER_LOAD_PROGRESS' && typeof data.percent === 'number') {
        setLoadPercent(data.percent);
        return;
      }

      if (data.type === 'HEWLASER_STATUS') {
        setBridgeReady(Boolean(data.ready));
        if (data.ready) setLoadPercent(null);
        return;
      }

      if (data.type === 'HEWLASER_LOAD_ERROR') {
        setErrorMsg(
          data.message
            ? `تعذر تحميل نواة Hew3D: ${String(data.message)}`
            : 'تعذر تحميل نواة Hew3D. يمكنك إعادة التحميل أو استخدام محرر الألواح السريع.'
        );
        return;
      }

      if (data.type === 'HEWLASER_LIVE_ERROR') {
        setExtracting(false);
        setErrorMsg(
          data.message ||
            'ارسم مجسماً أو افتح نموذجاً داخل Hew3D أولاً ثم أعد المحاولة.'
        );
        return;
      }

      if (data.type === 'HEWLASER_LIVE_MODEL' && typeof data.bytesBase64 === 'string') {
        setExtracting(true);
        setErrorMsg(null);
        try {
          const ab = base64ToArrayBuffer(data.bytesBase64);
          const result = await importHew3DBuffer(ab, data.fileName || 'hew3d-live.hew', {
            unit: 'auto',
            collapseSolidWalls: true,
          });
          if (result.panels.length === 0) {
            setErrorMsg('المشهد الحالي في Hew3D فارغ أو لا يحتوي على وجوه مستوية بعد. ارسم شكلاً ثلاثي الأبعاد أولاً.');
            return;
          }
          onModelExtracted(result);
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'تعذر تحويل النموذج من Hew3D.');
        } finally {
          setExtracting(false);
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [onModelExtracted]);

  const handleRequestLiveModel = () => {
    setErrorMsg(null);
    setExtracting(true);
    const win = iframeRef.current?.contentWindow;
    if (!win) {
      setExtracting(false);
      setErrorMsg('لم يكتمل تحميل نافذة Hew3D بعد.');
      return;
    }
    win.postMessage({ type: 'HEWLASER_EXPORT_LIVE' }, '*');
  };

  const handleReloadHew = () => {
    setBridgeReady(false);
    setLoadPercent(null);
    setErrorMsg(null);
    setReloadSeq((s) => s + 1);
  };

  const iframeSrc = reloadSeq === 0 ? '/hew/' : `/hew/?v=${reloadSeq}`;

  return (
    <div className="w-full h-full flex flex-col bg-[#0D1117]">
      {/* Compact Synchronization Action Strip */}
      <div className="shrink-0 px-4 py-2 bg-[#141922] border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-300">
          نسخة <strong className="text-slate-100">Hew3D</strong> مفتوحة المصدر مستضافة هنا بالكامل — ارسم نموذجك متعدد الطبقات ثم اضغط زر التحويل للتعشيق.
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleReloadHew}
            title="إعادة تحميل نافذة Hew3D"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1A202C] hover:bg-[#242C3D] border border-white/10 text-xs text-slate-300 transition-colors whitespace-nowrap"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>إعادة التحميل</span>
          </button>

          <button
            onClick={onOpenSimulator}
            className="px-3 py-1.5 rounded-lg bg-[#1A202C] hover:bg-[#242C3D] border border-white/10 text-xs text-slate-200 transition-colors whitespace-nowrap"
          >
            محرر الألواح السريع
          </button>

          <button
            onClick={handleRequestLiveModel}
            disabled={extracting || !bridgeReady}
            className="flex items-center gap-2 px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap"
          >
            {extracting ? (
              <ArrowLeftRight className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>
              {extracting
                ? 'جاري استلام التصميم...'
                : bridgeReady
                ? 'نقل الرسم للتعشيق والليزر (1–20mm)'
                : loadPercent !== null
                ? loadPercent < 100
                  ? `جاري تحميل النواة (${loadPercent}%)...`
                  : 'جاري تهيئة المشهد...'
                : 'جاري تشغيل Hew3D...'}
            </span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="shrink-0 px-4 py-2 bg-red-950/90 border-b border-red-500/40 text-xs text-red-200 flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button
            onClick={() => setErrorMsg(null)}
            className="text-[11px] opacity-80 hover:opacity-100 shrink-0"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Real Self-Hosted Open-Source Hew3D Viewport */}
      <div className="relative flex-1 bg-[#1b1a17]">
        <iframe
          key={reloadSeq}
          ref={iframeRef}
          src={iframeSrc}
          title="Hew3D Open Source CAD"
          className="w-full h-full border-0"
          allow="clipboard-read; clipboard-write"
        />
      </div>
    </div>
  );
};
