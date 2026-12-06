import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Download,
  FileCode2,
  Grid,
  Move,
  RefreshCw,
  Tag,
} from 'lucide-react';
import {
  exportNestedToDXF,
  exportNestedToSVG,
  nestPanelsOnLaserBed,
} from '../engine/nestingAndExport';
import {
  JointedPanel2D,
  LASER_BED_PRESETS,
  NestedPart,
  Vec2,
} from '../engine/types';

interface LaserUnfoldViewProps {
  jointedPanels: JointedPanel2D[];
  thicknessMm: number;
  kerfMm: number;
  onBackTo3D: () => void;
}

function pointsToSvgPath(pts: Vec2[], offsetX: number, offsetY: number): string {
  if (pts.length < 3) return '';
  return (
    pts
      .map(
        (p, i) =>
          `${i === 0 ? 'M' : 'L'}${(offsetX + p.x).toFixed(2)},${(offsetY + p.y).toFixed(2)}`
      )
      .join(' ') + ' Z'
  );
}

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const LaserUnfoldView: React.FC<LaserUnfoldViewProps> = ({
  jointedPanels,
  thicknessMm,
  kerfMm,
  onBackTo3D,
}) => {
  const [bedPresetId, setBedPresetId] = useState<string>('6040');
  const [bedWidth, setBedWidth] = useState<number>(600);
  const [bedHeight, setBedHeight] = useState<number>(400);
  const [marginMm, setMarginMm] = useState<number>(6);
  const [allowRotate90, setAllowRotate90] = useState<boolean>(true);
  const [includeLabels, setIncludeLabels] = useState<boolean>(true);
  const [customPositions, setCustomPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [draggingPartId, setDraggingPartId] = useState<string | null>(null);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });

  const nesting = useMemo(() => {
    return nestPanelsOnLaserBed(
      jointedPanels,
      bedWidth,
      bedHeight,
      marginMm,
      allowRotate90
    );
  }, [jointedPanels, bedWidth, bedHeight, marginMm, allowRotate90]);

  // Reset manual offsets whenever auto-nesting parameters or panels change
  useEffect(() => {
    setCustomPositions({});
  }, [jointedPanels, bedWidth, bedHeight, marginMm, allowRotate90]);

  const effectiveParts: NestedPart[] = useMemo(() => {
    return nesting.parts.map((part) => {
      const override = customPositions[part.panelId];
      return override ? { ...part, x: override.x, y: override.y } : part;
    });
  }, [nesting.parts, customPositions]);

  const handleSelectPreset = (id: string) => {
    setBedPresetId(id);
    const found = LASER_BED_PRESETS.find((p) => p.id === id);
    if (found) {
      setBedWidth(found.widthMm);
      setBedHeight(found.heightMm);
    }
  };

  const clientToSvgCoords = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const scaleX = bedWidth / rect.width;
    const scaleY = bedHeight / rect.height;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  };

  const handlePartPointerDown = (
    e: React.PointerEvent,
    part: NestedPart
  ) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const pt = clientToSvgCoords(e.clientX, e.clientY);
    dragOffsetRef.current = { dx: pt.x - part.x, dy: pt.y - part.y };
    setDraggingPartId(part.panelId);
    setSelectedPartId(part.panelId);
  };

  const handleSvgPointerMove = (e: React.PointerEvent) => {
    if (!draggingPartId) return;
    const pt = clientToSvgCoords(e.clientX, e.clientY);
    const newX = Math.max(0, Math.round(pt.x - dragOffsetRef.current.dx));
    const newY = Math.max(0, Math.round(pt.y - dragOffsetRef.current.dy));
    setCustomPositions((prev) => ({
      ...prev,
      [draggingPartId]: { x: newX, y: newY },
    }));
  };

  const handleSvgPointerUp = () => {
    setDraggingPartId(null);
  };

  const handleExportDXF = () => {
    const dxf = exportNestedToDXF(
      effectiveParts,
      bedWidth,
      bedHeight,
      includeLabels
    );
    downloadTextFile(
      `hewlaser_${thicknessMm}mm_${bedWidth}x${bedHeight}.dxf`,
      dxf,
      'application/dxf'
    );
  };

  const handleExportSVG = () => {
    const svg = exportNestedToSVG(
      effectiveParts,
      bedWidth,
      bedHeight,
      includeLabels
    );
    downloadTextFile(
      `hewlaser_${thicknessMm}mm_${bedWidth}x${bedHeight}.svg`,
      svg,
      'image/svg+xml'
    );
  };

  return (
    <div className="w-full h-full flex flex-col lg:flex-row bg-[#0D1117] text-[#E6EDF3] overflow-hidden">
      {/* Right Control Sidebar (RTL) */}
      <aside className="w-full lg:w-80 shrink-0 border-b lg:border-b-0 lg:border-l border-white/10 bg-[#141922] p-4 flex flex-col gap-4 overflow-y-auto">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
          <div>
            <h2 className="text-sm font-bold text-slate-100">
              فرد التصميم للقص بالليزر
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              سماكة اللوح <span className="font-mono-num text-amber-400">{thicknessMm} مم</span> · تعويض الليزر <span className="font-mono-num">{kerfMm} مم</span>
            </p>
          </div>
          <button
            onClick={onBackTo3D}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E2532] hover:bg-[#273040] text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            <span>العودة للمجسم</span>
          </button>
        </div>

        {/* Bed Size Presets */}
        <div className="space-y-2">
          <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
            <Grid className="w-3.5 h-3.5 text-amber-400" />
            <span>مقاس طاولة ماكينة الليزر</span>
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {LASER_BED_PRESETS.map((preset) => (
              <button
                key={preset.id}
                onClick={() => handleSelectPreset(preset.id)}
                className={`px-2.5 py-2 rounded-lg text-xs font-mono-num border transition-colors whitespace-nowrap ${
                  bedPresetId === preset.id
                    ? 'bg-amber-500/15 border-amber-500 text-amber-300 font-semibold'
                    : 'bg-[#1A202C] border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <div>
              <span className="block text-[11px] text-slate-400 mb-1">العرض (مم)</span>
              <input
                type="number"
                min={100}
                max={3000}
                value={bedWidth}
                onChange={(e) => {
                  setBedPresetId('custom');
                  setBedWidth(Math.max(100, Number(e.target.value) || 600));
                }}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D1117] border border-white/10 text-xs font-mono-num text-slate-100 focus:outline-none focus:border-amber-500"
              />
            </div>
            <div>
              <span className="block text-[11px] text-slate-400 mb-1">الارتفاع (مم)</span>
              <input
                type="number"
                min={100}
                max={3000}
                value={bedHeight}
                onChange={(e) => {
                  setBedPresetId('custom');
                  setBedHeight(Math.max(100, Number(e.target.value) || 400));
                }}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D1117] border border-white/10 text-xs font-mono-num text-slate-100 focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>
        </div>

        {/* Nesting Options */}
        <div className="space-y-3 pt-2 border-t border-white/10">
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-slate-300">المسافة بين القطع</span>
              <span className="font-mono-num text-amber-400">{marginMm} مم</span>
            </div>
            <input
              type="range"
              min={2}
              max={20}
              step={1}
              value={marginMm}
              onChange={(e) => setMarginMm(Number(e.target.value))}
              className="w-full cad-slider"
            />
          </div>

          <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
            <span>تدوير القطع 90° لتوفير المساحة</span>
            <input
              type="checkbox"
              checked={allowRotate90}
              onChange={(e) => setAllowRotate90(e.target.checked)}
              className="accent-amber-500 w-4 h-4"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
            <span className="flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-emerald-400" />
              <span>حفر أسماء وترقيم القطع (Engrave)</span>
            </span>
            <input
              type="checkbox"
              checked={includeLabels}
              onChange={(e) => setIncludeLabels(e.target.checked)}
              className="accent-amber-500 w-4 h-4"
            />
          </label>

          <button
            onClick={() => setCustomPositions({})}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#1A202C] hover:bg-[#232B3B] border border-white/10 text-xs text-slate-200 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>إعادة الترتيب التلقائي</span>
          </button>
        </div>

        {/* Clean Unboxed Stats */}
        <div className="pt-2 border-t border-white/10 space-y-1.5 text-xs">
          <div className="flex justify-between text-slate-400">
            <span>عدد الألواح المفردة</span>
            <span className="font-mono-num text-slate-100">{effectiveParts.length} قطعة</span>
          </div>
          <div className="flex justify-between text-slate-400">
            <span>إجمالي طول مسار الليزر</span>
            <span className="font-mono-num text-slate-100">{nesting.totalCutLengthMm} مم</span>
          </div>
          <div className="flex justify-between text-slate-400">
            <span>نسبة استغلال اللوح</span>
            <span className="font-mono-num text-emerald-400">{nesting.utilizationPct}%</span>
          </div>
          {nesting.overflowCount > 0 && (
            <p className="text-xs text-amber-400 pt-1">
              تنبيه: توجد {nesting.overflowCount} قطعة تتجاوز حدود الطاولة الحالية. يمكنك تكبير المقاس أو تحريك القطع.
            </p>
          )}
        </div>

        {/* Primary Export Actions */}
        <div className="mt-auto pt-3 border-t border-white/10 space-y-2">
          <button
            onClick={handleExportDXF}
            disabled={effectiveParts.length === 0}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>تصدير DXF لماكينة الليزر</span>
          </button>
          <button
            onClick={handleExportSVG}
            disabled={effectiveParts.length === 0}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#1E2532] hover:bg-[#293344] border border-white/15 disabled:opacity-40 text-slate-100 font-semibold text-xs transition-colors whitespace-nowrap"
          >
            <FileCode2 className="w-4 h-4 text-sky-400" />
            <span>تصدير SVG فيكتور (1:1 مم)</span>
          </button>
        </div>
      </aside>

      {/* Main 2D Laser Sheet Preview */}
      <main className="flex-1 flex flex-col p-4 lg:p-6 overflow-hidden">
        <div className="flex items-center justify-between gap-4 mb-3 text-xs text-slate-400">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="flex items-center gap-1.5 text-slate-200 font-medium">
              <Move className="w-3.5 h-3.5 text-amber-400" />
              <span>اسحب أي قطعة لإعادة ترتيبها على طاولة القص</span>
            </span>
            <span>·</span>
            <span className="text-red-400">الأحمر: قص خارجي</span>
            <span>·</span>
            <span className="text-sky-400">الأزرق: ثقوب وتعاشيق</span>
            <span>·</span>
            <span className="text-emerald-400">الأخضر: حفر ترقيم</span>
          </div>
          <div className="font-mono-num text-slate-300 whitespace-nowrap">
            {bedWidth} × {bedHeight} mm
          </div>
        </div>

        <div className="flex-1 rounded-xl border border-white/10 bg-[#0A0E14] p-4 flex items-center justify-center overflow-auto">
          {effectiveParts.length === 0 ? (
            <div className="text-center text-slate-400 text-sm">
              لا توجد ألواح في التصميم الحالي. عد إلى المشهد ثلاثي الأبعاد لرسم الألواح أولاً.
            </div>
          ) : (
            <svg
              ref={svgRef}
              viewBox={`-10 -10 ${bedWidth + 20} ${Math.max(bedHeight, nesting.usedHeightMm + 10) + 20}`}
              className="w-full h-full max-h-full select-none"
              onPointerMove={handleSvgPointerMove}
              onPointerUp={handleSvgPointerUp}
              onPointerLeave={handleSvgPointerUp}
            >
              {/* Subtle millimeter grid */}
              <defs>
                <pattern
                  id="laser-grid"
                  width="50"
                  height="50"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 50 0 L 0 0 0 50"
                    fill="none"
                    stroke="#1D2533"
                    strokeWidth="0.7"
                  />
                </pattern>
              </defs>

              {/* Bed Background */}
              <rect
                x={0}
                y={0}
                width={bedWidth}
                height={bedHeight}
                fill="url(#laser-grid)"
                stroke="#334155"
                strokeWidth="1.2"
                strokeDasharray="6 4"
              />

              {/* Unfolded Parts */}
              {effectiveParts.map((part, idx) => {
                const outerD = pointsToSvgPath(part.outline, part.x, part.y);
                const isSelected = part.panelId === selectedPartId;
                return (
                  <g
                    key={part.panelId}
                    onPointerDown={(e) => handlePartPointerDown(e, part)}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    {/* Faint material fill */}
                    <path
                      d={outerD}
                      fill={isSelected ? 'rgba(245, 158, 11, 0.16)' : 'rgba(217, 179, 130, 0.08)'}
                      stroke="#EF4444"
                      strokeWidth={isSelected ? '1.3' : '0.85'}
                      fillRule="evenodd"
                    />
                    {part.holes.map((hole, hIdx) => (
                      <path
                        key={hIdx}
                        d={pointsToSvgPath(hole, part.x, part.y)}
                        fill="#0A0E14"
                        stroke="#38BDF8"
                        strokeWidth="0.85"
                      />
                    ))}
                    {includeLabels && (
                      <text
                        x={part.x + part.width * 0.5}
                        y={part.y + part.height * 0.5}
                        fill="#22C55E"
                        fontSize="7"
                        fontFamily="Cairo, sans-serif"
                        textAnchor="middle"
                        dominantBaseline="middle"
                        pointerEvents="none"
                      >
                        {`P${idx + 1} · ${part.name}`}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          )}
        </div>
      </main>
    </div>
  );
};
