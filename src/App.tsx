import React, { useMemo, useState } from 'react';
import {
  ArrowUpFromLine,
  Box,
  ChevronDown,
  ChevronUp,
  Layers as LayersIcon,
  Link2,
  MousePointer2,
  Pentagon,
  RotateCw,
  Scissors,
  SlidersHorizontal,
  Square,
  Trash2,
  Undo2,
  Upload,
  Wand2,
} from 'lucide-react';
import { HewLiveEmbedView } from './components/HewLiveEmbedView';
import { LayersInspectorDrawer } from './components/LayersInspectorDrawer';
import { LaserUnfoldView } from './components/LaserUnfoldView';
import { PluginExportView } from './components/PluginExportView';
import { CameraPreset, Viewport3D } from './components/Viewport3D';
import { HewImportResult, importHew3DFile, ImportUnit } from './engine/hewImporter';
import { buildAllJointedPanels, detectAllSeams } from './engine/jointGeometry';
import { PROJECT_PRESETS } from './engine/presets';
import {
  CadTool,
  FingerJointConfig,
  Layer,
  MaterialType,
  Panel,
  SeamCandidate,
  WorkspaceMode,
} from './engine/types';

const THICKNESS_QUICK_PRESETS = [2, 3, 4, 6, 9, 12, 16, 20];

export default function App() {
  const initialPreset = PROJECT_PRESETS[0];

  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('hew_live');
  const [activePresetId, setActivePresetId] = useState<string>(initialPreset.id);
  const [presetMenuOpen, setPresetMenuOpen] = useState<boolean>(false);

  const [layers, setLayers] = useState<Layer[]>(initialPreset.layers);
  const [activeLayerId, setActiveLayerId] = useState<string>(initialPreset.layers[0].id);
  const [panels, setPanels] = useState<Panel[]>(initialPreset.panels);
  const [joints, setJoints] = useState<FingerJointConfig[]>(initialPreset.joints);

  // Global Material Thickness (1mm to 20mm) & Kerf
  const [thicknessMm, setThicknessMm] = useState<number>(4);
  const [thicknessConfirmed, setThicknessConfirmed] = useState<boolean>(false);
  const [kerfMm, setKerfMm] = useState<number>(0.15);

  // CAD Tool & Interlock State
  const [activeTool, setActiveTool] = useState<CadTool>('select');
  const [fingerCount, setFingerCount] = useState<number>(5);
  const [selectedPanelId, setSelectedPanelId] = useState<string | null>(null);
  const [selectedSeamId, setSelectedSeamId] = useState<string | null>(null);

  // View & Drawers
  const [layersDrawerOpen, setLayersDrawerOpen] = useState<boolean>(false);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [explodeAmount, setExplodeAmount] = useState<number>(0);
  const [cameraPresetTrigger, setCameraPresetTrigger] = useState<{
    preset: CameraPreset;
    seq: number;
  } | null>(null);

  // History stack for Undo
  const [history, setHistory] = useState<{ panels: Panel[]; joints: FingerJointConfig[] }[]>([]);

  // Import state from app.hew3d.com (.hew / .glb / .stl)
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importingFile, setImportingFile] = useState<boolean>(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const pushHistory = (prevPanels: Panel[], prevJoints: FingerJointConfig[]) => {
    setHistory((h) => [...h.slice(-14), { panels: prevPanels, joints: prevJoints }]);
  };

  const handleUndo = () => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const last = h[h.length - 1];
      setPanels(last.panels);
      setJoints(last.joints);
      return h.slice(0, -1);
    });
  };

  // Visible panels for seam detection & 3D rendering
  const visiblePanels = useMemo(() => {
    const visibleIds = new Set(layers.filter((l) => l.visible).map((l) => l.id));
    return panels.filter((p) => visibleIds.has(p.layerId));
  }, [panels, layers]);

  // Detect all intersections & angled seams across all visible layers
  const seams = useMemo(() => {
    return detectAllSeams(visiblePanels, thicknessMm);
  }, [visiblePanels, thicknessMm]);

  // Compute exact 2D jointed contours (with complementary interlocking fingers & slots)
  const jointedPanels = useMemo(() => {
    return buildAllJointedPanels(
      visiblePanels,
      layers,
      seams,
      joints,
      thicknessMm,
      kerfMm
    );
  }, [visiblePanels, layers, seams, joints, thicknessMm, kerfMm]);

  const selectedPanel = useMemo(
    () => panels.find((p) => p.id === selectedPanelId) ?? null,
    [panels, selectedPanelId]
  );

  const selectedSeam = useMemo(
    () => seams.find((s) => s.id === selectedSeamId) ?? null,
    [seams, selectedSeamId]
  );

  const selectedJoint = useMemo(
    () => joints.find((j) => j.seamId === selectedSeamId) ?? null,
    [joints, selectedSeamId]
  );

  // Choosing thickness (1-20mm) immediately reveals & activates the Interlock tool in the scene!
  const handleChooseThickness = (newThickness: number) => {
    const clamped = Math.max(1, Math.min(20, Math.round(newThickness * 2) / 2));
    setThicknessMm(clamped);
    if (!thicknessConfirmed) {
      setThicknessConfirmed(true);
      setActiveTool('interlock');
    }
  };

  const handleLoadPreset = (presetId: string) => {
    const found = PROJECT_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    pushHistory(panels, joints);
    setActivePresetId(found.id);
    setLayers(found.layers);
    setActiveLayerId(found.layers[0].id);
    setPanels(found.panels);
    setJoints(found.joints);
    setSelectedPanelId(null);
    setSelectedSeamId(null);
    setPresetMenuOpen(false);
    setImportNotice(null);
    setCameraPresetTrigger((prev) => ({ preset: 'iso', seq: (prev?.seq ?? 0) + 1 }));
  };

  const applyImportedHewModel = (result: HewImportResult) => {
    if (result.panels.length === 0) {
      setImportError('لم يتم العثور على ألواح مستوية صالحة في هذا الملف.');
      return;
    }
    pushHistory(panels, joints);
    setLayers(result.layers);
    setActiveLayerId(result.layers[0].id);
    setPanels(result.panels);
    setJoints([]);
    setSelectedPanelId(null);
    setSelectedSeamId(null);
    setImportError(null);
    setImportNotice(
      `تم استيراد ${result.fileName}: ${result.stats.extractedPanels} لوح في ${result.layers.length} طبقات (${result.stats.boundingBoxMm.x}×${result.stats.boundingBoxMm.y}×${result.stats.boundingBoxMm.z} mm) — اختر السماكة 1–20mm واضغط بين أي لوحين للتعشيق.`
    );
    setThicknessConfirmed(true);
    setActiveTool('interlock');
    setWorkspaceMode('design_3d');
    setCameraPresetTrigger((prev) => ({ preset: 'iso', seq: (prev?.seq ?? 0) + 1 }));
  };

  const handleImportHewFile = async (
    file: File,
    unit: ImportUnit = 'auto',
    collapseSolidWalls = true
  ) => {
    setImportingFile(true);
    setImportError(null);
    try {
      const res = await importHew3DFile(file, { unit, collapseSolidWalls });
      applyImportedHewModel(res);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'تعذر قراءة الملف المستورد.');
    } finally {
      setImportingFile(false);
    }
  };

  // Click between two panels -> apply complementary alternating finger joints
  const handleSelectSeam = (seam: SeamCandidate) => {
    setSelectedSeamId(seam.id);
    pushHistory(panels, joints);
    setJoints((prev) => {
      const idx = prev.findIndex((j) => j.seamId === seam.id);
      if (idx >= 0) {
        const current = prev[idx];
        // Update finger count if changed, or flip male/female order if clicked again with same count
        const next = [...prev];
        if (current.fingerCount !== fingerCount) {
          next[idx] = { ...current, fingerCount };
        } else {
          next[idx] = { ...current, invertOrder: !current.invertOrder };
        }
        return next;
      }
      return [
        ...prev,
        {
          id: `joint_${seam.id}`,
          seamId: seam.id,
          panelAId: seam.panelAId,
          panelBId: seam.panelBId,
          fingerCount,
          invertOrder: false,
          angleDeg: seam.angleDeg,
          seamType: seam.seamType,
        },
      ];
    });
  };

  const handleChangeFingerCount = (nextCount: number) => {
    const clamped = Math.max(2, Math.min(24, nextCount));
    setFingerCount(clamped);
    // Live-update selected seam if one is selected
    if (selectedSeamId) {
      setJoints((prev) =>
        prev.map((j) =>
          j.seamId === selectedSeamId ? { ...j, fingerCount: clamped } : j
        )
      );
    }
  };

  const handleAutoJointAllSeams = () => {
    if (seams.length === 0) return;
    pushHistory(panels, joints);
    setThicknessConfirmed(true);
    const all: FingerJointConfig[] = seams.map((s) => ({
      id: `joint_${s.id}`,
      seamId: s.id,
      panelAId: s.panelAId,
      panelBId: s.panelBId,
      fingerCount,
      invertOrder: false,
      angleDeg: s.angleDeg,
      seamType: s.seamType,
    }));
    setJoints(all);
  };

  const handleClearAllJoints = () => {
    if (joints.length === 0) return;
    pushHistory(panels, joints);
    setJoints([]);
    setSelectedSeamId(null);
  };

  const handleAddPanels = (newPanels: Panel[]) => {
    pushHistory(panels, joints);
    setPanels((prev) => [...prev, ...newPanels]);
  };

  const handleUpdatePanel = (updated: Panel) => {
    setPanels((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  };

  const handleDeletePanel = (id: string) => {
    pushHistory(panels, joints);
    setPanels((prev) => prev.filter((p) => p.id !== id));
    setJoints((prev) => prev.filter((j) => j.panelAId !== id && j.panelBId !== id));
    if (selectedPanelId === id) setSelectedPanelId(null);
  };

  const handleDuplicatePanelToLayer = (panel: Panel, targetLayerId: string) => {
    pushHistory(panels, joints);
    const clone: Panel = {
      ...panel,
      id: `${panel.id}_copy_${Date.now().toString(36)}`,
      name: `${panel.name} (نسخة)`,
      layerId: targetLayerId,
      origin: {
        x: panel.origin.x + panel.normal.x * (thicknessMm + 10),
        y: panel.origin.y + panel.normal.y * (thicknessMm + 10),
        z: panel.origin.z + panel.normal.z * (thicknessMm + 10),
      },
    };
    setPanels((prev) => [...prev, clone]);
    setSelectedPanelId(clone.id);
  };

  const handleAddLayer = (name: string) => {
    const palette = ['#F59E0B', '#38BDF8', '#34D399', '#A78BFA', '#FB7185'];
    const id = `layer_${Date.now().toString(36)}`;
    const color = palette[layers.length % palette.length];
    setLayers((prev) => [
      ...prev,
      { id, name, color, visible: true, locked: false, material: 'birch' },
    ]);
    setActiveLayerId(id);
  };

  const triggerCamera = (preset: CameraPreset) => {
    setCameraPresetTrigger((prev) => ({ preset, seq: (prev?.seq ?? 0) + 1 }));
  };

  const showInterlockGizmos = thicknessConfirmed || activeTool === 'interlock';

  const cadTools: { id: CadTool; label: string; icon: React.ReactNode; highlight?: boolean }[] = [
    { id: 'select', label: 'تحديد وتحرير', icon: <MousePointer2 className="w-4 h-4" /> },
    { id: 'rectangle', label: 'رسم مستطيل', icon: <Square className="w-4 h-4" /> },
    { id: 'polygon', label: 'رسم مضلع حر', icon: <Pentagon className="w-4 h-4" /> },
    { id: 'push_pull', label: 'دفع وسحب (3D)', icon: <ArrowUpFromLine className="w-4 h-4" /> },
    { id: 'tilt_rotate', label: 'تدوير وإمالة', icon: <RotateCw className="w-4 h-4" /> },
    {
      id: 'interlock',
      label: 'أداة التعشيق المباشر',
      icon: <Link2 className="w-4 h-4" />,
      highlight: showInterlockGizmos,
    },
  ];

  return (
    <div className="w-full h-full flex flex-col bg-[#0D1117] text-[#E6EDF3] overflow-hidden">
      {/* Top Bar (Strict 3-Zone Contract: Brand — Nav Links — Primary CTA) */}
      <header className="h-12 shrink-0 flex items-center justify-between gap-8 px-4 border-b border-white/10 bg-[#121720] z-30">
        {/* Zone 1: Brand Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setWorkspaceMode('design_3d');
          }}
          className="text-base font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0"
        >
          HewLaser 3D
        </a>

        {/* Zone 2: Concise Single-Line Workspace Links */}
        <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-300">
          <div className="relative">
            <button
              onClick={() => setPresetMenuOpen((v) => !v)}
              className="flex items-center gap-1 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0"
            >
              <span>النماذج الجاهزة</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {presetMenuOpen && (
              <div className="absolute top-8 right-0 w-72 rounded-xl bg-[#161C26] border border-white/12 shadow-2xl p-1.5 z-40">
                {PROJECT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    onClick={() => handleLoadPreset(preset.id)}
                    className={`w-full text-right px-3 py-2 rounded-lg transition-colors ${
                      activePresetId === preset.id
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'hover:bg-white/5 text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-semibold">{preset.name}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{preset.subtitle}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            onClick={() => setWorkspaceMode('hew_live')}
            className={`hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0 ${
              workspaceMode === 'hew_live' ? 'text-emerald-400 font-semibold' : ''
            }`}
          >
            Hew3D المباشر
          </button>

          <button
            onClick={() => setWorkspaceMode('plugin_export')}
            className={`hover:text-amber-300 transition-colors whitespace-nowrap shrink-0 ${
              workspaceMode === 'plugin_export' ? 'text-amber-400 font-semibold' : ''
            }`}
          >
            إضافة Hew3D
          </button>

          <button
            onClick={() => {
              setWorkspaceMode('design_3d');
              setLayersDrawerOpen((v) => !v);
            }}
            className={`hover:text-amber-300 transition-colors whitespace-nowrap shrink-0 ${
              layersDrawerOpen && workspaceMode === 'design_3d' ? 'text-amber-400' : ''
            }`}
          >
            الطبقات والخصائص
          </button>

          <button
            onClick={() => {
              setWorkspaceMode('design_3d');
              triggerCamera('iso');
            }}
            className={`hover:text-amber-300 transition-colors whitespace-nowrap shrink-0 ${
              workspaceMode === 'design_3d' ? 'text-sky-300' : ''
            }`}
          >
            السماكة والتعشيق 3D
          </button>

          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={importingFile}
            className="flex items-center gap-1.5 hover:text-emerald-300 text-slate-300 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{importingFile ? 'جاري الاستيراد...' : 'استيراد ملف'}</span>
          </button>

          <button
            onClick={() => {
              setWorkspaceMode('design_3d');
              setExplodeAmount((v) => (v > 0.1 ? 0 : 0.75));
            }}
            className={`hover:text-amber-300 transition-colors whitespace-nowrap shrink-0 ${
              explodeAmount > 0.1 ? 'text-sky-400' : ''
            }`}
          >
            فصل الألواح للمعاينة
          </button>
        </nav>

        <input
          ref={fileInputRef}
          type="file"
          accept=".hew,.glb,.gltf,.stl"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleImportHewFile(f);
            e.target.value = '';
          }}
        />

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center shrink-0">
          <button
            onClick={() =>
              setWorkspaceMode((m) => (m === 'unfold_laser' ? 'design_3d' : 'unfold_laser'))
            }
            className="flex items-center gap-2 px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap shrink-0"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>
              {workspaceMode === 'unfold_laser'
                ? 'العودة للرسم 3D'
                : 'فرد التصميم لليزر'}
            </span>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="relative flex-1 overflow-hidden">
        {workspaceMode === 'hew_live' ? (
          <HewLiveEmbedView
            onModelExtracted={applyImportedHewModel}
            onOpenSimulator={() => setWorkspaceMode('design_3d')}
          />
        ) : workspaceMode === 'plugin_export' ? (
          <PluginExportView
            onBackTo3D={() => setWorkspaceMode('design_3d')}
            onImportedModel={applyImportedHewModel}
          />
        ) : workspaceMode === 'unfold_laser' ? (
          <LaserUnfoldView
            jointedPanels={jointedPanels}
            thicknessMm={thicknessMm}
            kerfMm={kerfMm}
            onBackTo3D={() => setWorkspaceMode('design_3d')}
          />
        ) : (
          <>
            {/* 100% Unobstructed 3D Viewport */}
            <Viewport3D
              panels={panels}
              jointedPanels={jointedPanels}
              layers={layers}
              activeLayerId={activeLayerId}
              seams={seams}
              joints={joints}
              thicknessMm={thicknessMm}
              activeTool={activeTool}
              showInterlockGizmos={showInterlockGizmos}
              fingerCount={fingerCount}
              selectedPanelId={selectedPanelId}
              selectedSeamId={selectedSeamId}
              explodeAmount={explodeAmount}
              cameraPresetTrigger={cameraPresetTrigger}
              onSelectPanel={setSelectedPanelId}
              onSelectSeam={handleSelectSeam}
              onAddPanels={handleAddPanels}
              onUpdatePanel={handleUpdatePanel}
              onSetTool={setActiveTool}
            />

            {/* Top-Right Compact Scene Metadata (Unboxed Clean Typography) */}
            <div className="absolute top-3 right-3 z-10 flex flex-col items-end gap-2 pointer-events-none">
              <div className="flex items-center gap-2 text-xs text-slate-400 bg-[#121720]/90 px-3 py-1.5 rounded-lg border border-white/10">
                <span className="text-slate-200 font-medium">{layers.length} طبقات</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">{visiblePanels.length} لوح</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">{seams.length} وصلات مكتشفة</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num text-emerald-400">{joints.length} معشّق</span>
              </div>

              {(importNotice || importError) && (
                <div
                  className={`pointer-events-auto max-w-md px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-3 ${
                    importError
                      ? 'bg-red-950/90 border-red-500/40 text-red-200'
                      : 'bg-emerald-950/90 border-emerald-500/40 text-emerald-200'
                  }`}
                >
                  <span>{importError ?? importNotice}</span>
                  <button
                    onClick={() => {
                      setImportNotice(null);
                      setImportError(null);
                    }}
                    className="text-[11px] opacity-75 hover:opacity-100 shrink-0"
                  >
                    إغلاق
                  </button>
                </div>
              )}
            </div>

            {/* Left Slim Hew3D Tool Rail */}
            <div className="absolute top-3 left-3 z-20 flex flex-col gap-1.5 p-1.5 rounded-xl bg-[#141922]/96 border border-white/10 shadow-xl">
              {cadTools.map((t) => {
                const isActive = activeTool === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => {
                      setActiveTool(t.id);
                      if (t.id === 'interlock') setThicknessConfirmed(true);
                    }}
                    title={t.label}
                    aria-label={t.label}
                    className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors ${
                      isActive
                        ? 'bg-amber-500 text-slate-950 font-bold'
                        : t.highlight
                        ? 'bg-sky-500/15 text-sky-300 border border-sky-400/40 hover:bg-sky-500/25'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {t.icon}
                  </button>
                );
              })}

              <div className="h-px bg-white/10 my-0.5" />

              <button
                onClick={handleUndo}
                disabled={history.length === 0}
                title="تراجع"
                aria-label="تراجع"
                className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-300 hover:bg-white/10 disabled:opacity-30 transition-colors"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                onClick={() => setLayersDrawerOpen((v) => !v)}
                title="الطبقات والخصائص"
                aria-label="الطبقات والخصائص"
                className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors ${
                  layersDrawerOpen
                    ? 'bg-white/15 text-amber-300'
                    : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                <LayersIcon className="w-4 h-4" />
              </button>
              <button
                onClick={() => triggerCamera('top')}
                title="منظور علوي"
                aria-label="منظور علوي"
                className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-300 hover:bg-white/10 transition-colors text-[10px] font-mono-num"
              >
                TOP
              </button>
              <button
                onClick={() => triggerCamera('iso')}
                title="منظور أيزومتري"
                aria-label="منظور أيزومتري"
                className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-300 hover:bg-white/10 transition-colors"
              >
                <Box className="w-4 h-4" />
              </button>
            </div>

            {/* Collapsible Layers & Inspector Drawer */}
            <LayersInspectorDrawer
              isOpen={layersDrawerOpen}
              onClose={() => setLayersDrawerOpen(false)}
              layers={layers}
              activeLayerId={activeLayerId}
              panels={panels}
              selectedPanel={selectedPanel}
              onSelectActiveLayer={setActiveLayerId}
              onAddLayer={handleAddLayer}
              onToggleLayerVisible={(id) =>
                setLayers((prev) =>
                  prev.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l))
                )
              }
              onToggleLayerLock={(id) =>
                setLayers((prev) =>
                  prev.map((l) => (l.id === id ? { ...l, locked: !l.locked } : l))
                )
              }
              onChangeLayerMaterial={(id, mat: MaterialType) =>
                setLayers((prev) =>
                  prev.map((l) => (l.id === id ? { ...l, material: mat } : l))
                )
              }
              onSelectPanel={setSelectedPanelId}
              onUpdatePanel={handleUpdatePanel}
              onDeletePanel={handleDeletePanel}
              onDuplicatePanelToLayer={handleDuplicatePanelToLayer}
              onAddPanels={handleAddPanels}
            />

            {/* Collapsible Unified Bottom Laser Control Dock */}
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 w-[min(960px,95vw)] flex flex-col items-center pointer-events-none">
              {/* Collapse / Expand Handle */}
              <button
                onClick={() => setDockCollapsed((c) => !c)}
                className="pointer-events-auto flex items-center gap-1.5 px-3 py-1 rounded-t-lg bg-[#141922]/96 border border-b-0 border-white/10 text-[11px] font-medium text-slate-300 hover:text-amber-300 transition-colors"
              >
                {dockCollapsed ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>إظهار أدوات السماكة والتعشيق</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>إخفاء الشريط</span>
                  </>
                )}
              </button>

              {!dockCollapsed && (
                <div className="pointer-events-auto w-full rounded-xl bg-[#141922]/96 border border-white/12 shadow-2xl p-3.5 flex flex-col gap-3">
                  {/* Row 1: Thickness (1-20 mm) + Direct Interlock Activation */}
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3 flex-1 min-w-[280px]">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100 whitespace-nowrap shrink-0">
                        <SlidersHorizontal className="w-4 h-4 text-amber-400" />
                        <span>سماكة الشكل بالكامل</span>
                      </div>

                      <input
                        type="range"
                        min={1}
                        max={20}
                        step={0.5}
                        value={thicknessMm}
                        onChange={(e) => handleChooseThickness(Number(e.target.value))}
                        aria-label="سماكة الشكل من 1 إلى 20 ملم"
                        className="flex-1 cad-slider min-w-[110px]"
                      />

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => handleChooseThickness(thicknessMm - 1)}
                          className="w-7 h-7 rounded bg-[#1E2532] hover:bg-[#293344] border border-white/10 text-xs font-mono-num"
                        >
                          -
                        </button>
                        <span className="w-16 text-center px-2 py-1 rounded bg-[#0D1117] border border-amber-500/40 text-xs font-mono-num font-bold text-amber-300">
                          {thicknessMm} mm
                        </span>
                        <button
                          onClick={() => handleChooseThickness(thicknessMm + 1)}
                          className="w-7 h-7 rounded bg-[#1E2532] hover:bg-[#293344] border border-white/10 text-xs font-mono-num"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    {/* Quick Thickness Buttons (1-20 mm) */}
                    <div className="flex items-center gap-1 flex-wrap">
                      {THICKNESS_QUICK_PRESETS.map((val) => (
                        <button
                          key={val}
                          onClick={() => handleChooseThickness(val)}
                          className={`px-2 py-1 rounded text-[11px] font-mono-num border transition-colors whitespace-nowrap ${
                            thicknessMm === val && thicknessConfirmed
                              ? 'bg-amber-500 text-slate-950 border-amber-400 font-bold'
                              : 'bg-[#1A202C] border-white/10 text-slate-300 hover:border-white/25'
                          }`}
                        >
                          {val}mm
                        </button>
                      ))}
                    </div>

                    {!thicknessConfirmed && (
                      <button
                        onClick={() => {
                          setThicknessConfirmed(true);
                          setActiveTool('interlock');
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap shrink-0"
                      >
                        تطبيق السماكة وإظهار التعشيق
                      </button>
                    )}
                  </div>

                  {/* Row 2: Live Interlocking Controls (appears immediately once thickness is chosen or tool active) */}
                  {showInterlockGizmos && (
                    <div className="pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 flex-wrap">
                        <div className="flex items-center gap-2 text-xs">
                          <Link2 className="w-4 h-4 text-sky-400" />
                          <span className="font-semibold text-slate-100 whitespace-nowrap">
                            أداة التعشيق المباشر
                          </span>
                          <span className="text-slate-400 whitespace-nowrap">
                            · اضغط بين أي لوحين في المشهد ({seams.length} وصلة متاحة)
                          </span>
                        </div>

                        {/* Finger Count Control */}
                        <div className="flex items-center gap-1.5 bg-[#0D1117] px-2.5 py-1 rounded-lg border border-white/10">
                          <span className="text-[11px] text-slate-300 whitespace-nowrap">
                            عدد التعشيقات:
                          </span>
                          <button
                            onClick={() => handleChangeFingerCount(fingerCount - 1)}
                            className="w-6 h-6 rounded bg-[#1E2532] hover:bg-[#293344] text-xs font-mono-num"
                          >
                            -
                          </button>
                          <span className="w-7 text-center text-xs font-mono-num font-bold text-sky-300">
                            {fingerCount}
                          </span>
                          <button
                            onClick={() => handleChangeFingerCount(fingerCount + 1)}
                            className="w-6 h-6 rounded bg-[#1E2532] hover:bg-[#293344] text-xs font-mono-num"
                          >
                            +
                          </button>
                        </div>

                        {/* Kerf Control */}
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-300">
                          <span>سماكة الشعاع:</span>
                          <input
                            type="number"
                            min={0}
                            max={0.5}
                            step={0.05}
                            value={kerfMm}
                            onChange={(e) =>
                              setKerfMm(
                                Math.max(0, Math.min(0.5, Number(e.target.value) || 0))
                              )
                            }
                            className="w-16 px-1.5 py-1 rounded bg-[#0D1117] border border-white/10 text-xs font-mono-num text-slate-100"
                          />
                          <span className="font-mono-num text-slate-400">mm</span>
                        </div>
                      </div>

                      {/* Seam Action Buttons */}
                      <div className="flex items-center gap-2 flex-wrap">
                        {selectedSeam && selectedJoint && (
                          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1A202C] border border-amber-500/40 text-xs">
                            <span className="font-mono-num text-amber-300">
                              زاوية {selectedSeam.angleDeg}°
                            </span>
                            <button
                              onClick={() =>
                                setJoints((prev) =>
                                  prev.map((j) =>
                                    j.seamId === selectedSeam.id
                                      ? { ...j, invertOrder: !j.invertOrder }
                                      : j
                                  )
                                )
                              }
                              className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[11px] text-slate-100"
                            >
                              عكس
                            </button>
                            <button
                              onClick={() => {
                                pushHistory(panels, joints);
                                setJoints((prev) =>
                                  prev.filter((j) => j.seamId !== selectedSeam.id)
                                );
                              }}
                              className="p-0.5 text-red-400 hover:text-red-300"
                              title="حذف تعشيق هذه الوصلة"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}

                        <button
                          onClick={handleAutoJointAllSeams}
                          disabled={seams.length === 0}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-40"
                        >
                          <Wand2 className="w-3.5 h-3.5" />
                          <span>تعشيق كل الزوايا ({seams.length})</span>
                        </button>

                        {joints.length > 0 && (
                          <button
                            onClick={handleClearAllJoints}
                            className="px-2.5 py-1.5 rounded-lg bg-[#1A202C] hover:bg-red-500/20 border border-white/10 text-slate-300 hover:text-red-300 text-xs transition-colors whitespace-nowrap"
                          >
                            مسح التعاشيق
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
