import React, { useState } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  Layers as LayersIcon,
  Lock,
  Plus,
  RotateCw,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { extrudePolygonToPanels } from '../engine/jointGeometry';
import { norm3, rotateVec3AroundAxis } from '../engine/math3d';
import {
  Layer,
  MATERIAL_OPTIONS,
  MaterialType,
  Panel,
  Vec2,
} from '../engine/types';

interface LayersInspectorDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  layers: Layer[];
  activeLayerId: string;
  panels: Panel[];
  selectedPanel: Panel | null;
  onSelectActiveLayer: (id: string) => void;
  onAddLayer: (name: string) => void;
  onToggleLayerVisible: (id: string) => void;
  onToggleLayerLock: (id: string) => void;
  onChangeLayerMaterial: (id: string, mat: MaterialType) => void;
  onSelectPanel: (id: string) => void;
  onUpdatePanel: (panel: Panel) => void;
  onDeletePanel: (id: string) => void;
  onDuplicatePanelToLayer: (panel: Panel, targetLayerId: string) => void;
  onAddPanels: (newPanels: Panel[]) => void;
}

export const LayersInspectorDrawer: React.FC<LayersInspectorDrawerProps> = ({
  isOpen,
  onClose,
  layers,
  activeLayerId,
  panels,
  selectedPanel,
  onSelectActiveLayer,
  onAddLayer,
  onToggleLayerVisible,
  onToggleLayerLock,
  onChangeLayerMaterial,
  onSelectPanel,
  onUpdatePanel,
  onDeletePanel,
  onDuplicatePanelToLayer,
  onAddPanels,
}) => {
  const [newLayerName, setNewLayerName] = useState('');
  const [polySides, setPolySides] = useState(6);
  const [polyRadius, setPolyRadius] = useState(65);
  const [polyHeight, setPolyHeight] = useState(90);
  const [polyTiltDeg, setPolyTiltDeg] = useState(0);
  const [tiltStepDeg, setTiltStepDeg] = useState(15);

  if (!isOpen) return null;

  const handleCreateLayer = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newLayerName.trim();
    if (!trimmed) return;
    onAddLayer(trimmed);
    setNewLayerName('');
  };

  const handleCreatePolygonStructure = () => {
    const pts: Vec2[] = [];
    for (let i = 0; i < polySides; i++) {
      const a = (i * 2 * Math.PI) / polySides;
      pts.push({
        x: Math.cos(a) * polyRadius,
        y: Math.sin(a) * polyRadius,
      });
    }
    const generated = extrudePolygonToPanels(
      pts,
      polyHeight,
      activeLayerId,
      `مجسم_${polySides}_أضلاع`,
      false,
      polyTiltDeg
    );
    onAddPanels(generated);
  };

  const handleRotateSelected = (deg: number) => {
    if (!selectedPanel) return;
    const rad = (deg * Math.PI) / 180;
    onUpdatePanel({
      ...selectedPanel,
      vAxis: norm3(rotateVec3AroundAxis(selectedPanel.vAxis, selectedPanel.uAxis, rad)),
      normal: norm3(rotateVec3AroundAxis(selectedPanel.normal, selectedPanel.uAxis, rad)),
    });
  };

  return (
    <aside className="absolute top-14 right-3 bottom-24 w-80 z-20 rounded-xl bg-[#141922]/96 border border-white/10 shadow-2xl flex flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-100">
          <LayersIcon className="w-4 h-4 text-amber-400" />
          <span>الطبقات والخصائص</span>
        </div>
        <button
          onClick={onClose}
          aria-label="إغلاق لوحة الطبقات"
          className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-slate-100 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {/* Layers List */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-200">طبقات الرسم المتعددة</span>
            <span className="text-slate-400 font-mono-num">{layers.length} طبقات</span>
          </div>

          <div className="space-y-1.5">
            {layers.map((layer) => {
              const isActive = layer.id === activeLayerId;
              const layerPanelsCount = panels.filter((p) => p.layerId === layer.id).length;
              return (
                <div
                  key={layer.id}
                  onClick={() => onSelectActiveLayer(layer.id)}
                  className={`p-2.5 rounded-lg border cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-amber-500/10 border-amber-500/60'
                      : 'bg-[#1A202C]/70 border-white/10 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: layer.color }}
                      />
                      <span className="text-xs font-medium text-slate-100 truncate">
                        {layer.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[11px] text-slate-400 font-mono-num ml-1">
                        {layerPanelsCount}
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleLayerVisible(layer.id);
                        }}
                        className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-slate-100"
                        title={layer.visible ? 'إخفاء الطبقة' : 'إظهار الطبقة'}
                      >
                        {layer.visible ? (
                          <Eye className="w-3.5 h-3.5" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5 text-slate-600" />
                        )}
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleLayerLock(layer.id);
                        }}
                        className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-slate-100"
                        title={layer.locked ? 'فك القفل' : 'قفل الطبقة'}
                      >
                        {layer.locked ? (
                          <Lock className="w-3.5 h-3.5 text-amber-400" />
                        ) : (
                          <Unlock className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Layer Material Selector */}
                  <div className="mt-2" onClick={(e) => e.stopPropagation()}>
                    <select
                      value={layer.material}
                      onChange={(e) =>
                        onChangeLayerMaterial(layer.id, e.target.value as MaterialType)
                      }
                      className="w-full px-2 py-1 rounded bg-[#0D1117] border border-white/10 text-[11px] text-slate-300 focus:outline-none focus:border-amber-500"
                    >
                      {MATERIAL_OPTIONS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={handleCreateLayer} className="flex gap-1.5 pt-1">
            <input
              type="text"
              placeholder="اسم طبقة جديدة..."
              value={newLayerName}
              onChange={(e) => setNewLayerName(e.target.value)}
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#0D1117] border border-white/10 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
            <button
              type="submit"
              className="px-2.5 py-1.5 rounded-lg bg-[#1E2532] hover:bg-[#283142] border border-white/10 text-xs text-slate-200 flex items-center gap-1 shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-amber-400" />
              <span>إضافة</span>
            </button>
          </form>
        </section>

        {/* Selected Panel Inspector */}
        {selectedPanel && (
          <section className="pt-4 border-t border-white/10 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-400">
                اللوح المحدد
              </span>
              <button
                onClick={() => onDeletePanel(selectedPanel.id)}
                className="flex items-center gap-1 text-xs text-red-400 hover:text-red-300"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>حذف</span>
              </button>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">اسم اللوح</label>
              <input
                type="text"
                value={selectedPanel.name}
                onChange={(e) =>
                  onUpdatePanel({ ...selectedPanel, name: e.target.value })
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D1117] border border-white/10 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                تدوير / إمالة اللوح بالدرجات
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => handleRotateSelected(-tiltStepDeg)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#1A202C] hover:bg-[#252D3D] border border-white/10 text-xs font-mono-num text-slate-200"
                >
                  -{tiltStepDeg}°
                </button>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={tiltStepDeg}
                  onChange={(e) =>
                    setTiltStepDeg(Math.max(1, Math.min(90, Number(e.target.value) || 15)))
                  }
                  className="w-16 text-center px-2 py-1.5 rounded-lg bg-[#0D1117] border border-white/10 text-xs font-mono-num text-slate-100"
                />
                <button
                  onClick={() => handleRotateSelected(tiltStepDeg)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#1A202C] hover:bg-[#252D3D] border border-white/10 text-xs font-mono-num text-slate-200 flex items-center gap-1"
                >
                  <RotateCw className="w-3 h-3 text-amber-400" />
                  <span>+{tiltStepDeg}°</span>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                نسخ اللوح إلى طبقة أخرى
              </label>
              <div className="flex gap-1.5 flex-wrap">
                {layers.map((l) => (
                  <button
                    key={l.id}
                    onClick={() => onDuplicatePanelToLayer(selectedPanel, l.id)}
                    className="flex items-center gap-1 px-2 py-1 rounded bg-[#1A202C] hover:bg-[#262F40] border border-white/10 text-[11px] text-slate-300"
                  >
                    <Copy className="w-3 h-3 text-sky-400" />
                    <span className="truncate max-w-[110px]">{l.name}</span>
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Quick Multi-Angle Polygon Builder */}
        <section className="pt-4 border-t border-white/10 space-y-2.5">
          <span className="block text-xs font-semibold text-slate-200">
            منشئ مجسم متعدد الأضلاع والزوايا
          </span>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <span className="block text-[11px] text-slate-400 mb-1">عدد الأضلاع</span>
              <input
                type="number"
                min={3}
                max={12}
                value={polySides}
                onChange={(e) => setPolySides(Math.max(3, Math.min(12, Number(e.target.value) || 6)))}
                className="w-full px-2 py-1.5 rounded-lg bg-[#0D1117] border border-white/10 font-mono-num text-slate-100"
              />
            </div>
            <div>
              <span className="block text-[11px] text-slate-400 mb-1">نصف القطر (مم)</span>
              <input
                type="number"
                min={25}
                max={200}
                value={polyRadius}
                onChange={(e) => setPolyRadius(Math.max(25, Number(e.target.value) || 65))}
                className="w-full px-2 py-1.5 rounded-lg bg-[#0D1117] border border-white/10 font-mono-num text-slate-100"
              />
            </div>
            <div>
              <span className="block text-[11px] text-slate-400 mb-1">الارتفاع (مم)</span>
              <input
                type="number"
                min={25}
                max={250}
                value={polyHeight}
                onChange={(e) => setPolyHeight(Math.max(25, Number(e.target.value) || 90))}
                className="w-full px-2 py-1.5 rounded-lg bg-[#0D1117] border border-white/10 font-mono-num text-slate-100"
              />
            </div>
            <div>
              <span className="block text-[11px] text-slate-400 mb-1">زاوية الميل (°)</span>
              <input
                type="number"
                min={-45}
                max={45}
                value={polyTiltDeg}
                onChange={(e) => setPolyTiltDeg(Math.max(-45, Math.min(45, Number(e.target.value) || 0)))}
                className="w-full px-2 py-1.5 rounded-lg bg-[#0D1117] border border-white/10 font-mono-num text-slate-100"
              />
            </div>
          </div>
          <button
            onClick={handleCreatePolygonStructure}
            className="w-full py-2 rounded-lg bg-[#1E2532] hover:bg-[#283244] border border-white/10 text-xs font-semibold text-sky-300 transition-colors"
          >
            إدراج المجسم في الطبقة النشطة
          </button>
        </section>

        {/* Panels list */}
        <section className="pt-4 border-t border-white/10 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-200">ألواح المشروع</span>
            <span className="font-mono-num text-slate-400">{panels.length} لوح</span>
          </div>
          <div className="space-y-1 max-h-40 overflow-y-auto">
            {panels.map((p) => (
              <button
                key={p.id}
                onClick={() => onSelectPanel(p.id)}
                className={`w-full text-right px-2.5 py-1.5 rounded text-xs flex items-center justify-between transition-colors ${
                  selectedPanel?.id === p.id
                    ? 'bg-amber-500/15 text-amber-300'
                    : 'hover:bg-white/5 text-slate-300'
                }`}
              >
                <span className="truncate">{p.name}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </aside>
  );
};
