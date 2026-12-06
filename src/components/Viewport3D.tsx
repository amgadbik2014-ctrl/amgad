import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  extrudePolygonToPanels,
  makeRectPanel,
} from '../engine/jointGeometry';
import {
  add3,
  buildBasisFromNormal,
  cross3,
  dot3,
  norm3,
  rotateVec3AroundAxis,
  scale3,
  sub3,
  world3ToLocal2,
} from '../engine/math3d';
import {
  CadTool,
  FingerJointConfig,
  JointedPanel2D,
  Layer,
  MATERIAL_OPTIONS,
  MaterialType,
  Panel,
  SeamCandidate,
  Vec2,
  Vec3,
} from '../engine/types';

export type CameraPreset = 'iso' | 'top' | 'front' | 'right';

interface Viewport3DProps {
  panels: Panel[];
  jointedPanels: JointedPanel2D[];
  layers: Layer[];
  activeLayerId: string;
  seams: SeamCandidate[];
  joints: FingerJointConfig[];
  thicknessMm: number;
  activeTool: CadTool;
  showInterlockGizmos: boolean;
  fingerCount: number;
  selectedPanelId: string | null;
  selectedSeamId: string | null;
  explodeAmount: number; // 0..1
  cameraPresetTrigger: { preset: CameraPreset; seq: number } | null;
  onSelectPanel: (id: string | null) => void;
  onSelectSeam: (seam: SeamCandidate) => void;
  onAddPanels: (newPanels: Panel[]) => void;
  onUpdatePanel: (panel: Panel) => void;
  onSetTool: (tool: CadTool) => void;
}

interface HoverSeamBadge {
  seam: SeamCandidate;
  panelAName: string;
  panelBName: string;
  hasJoint: boolean;
  existingCount?: number;
  screenX: number;
  screenY: number;
}

interface DrawHudInfo {
  label: string;
  screenX: number;
  screenY: number;
}

function createWoodTexture(baseHex: string, grainHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = grainHex;
  for (let i = 0; i < 64; i++) {
    ctx.globalAlpha = 0.06 + (i % 5) * 0.025;
    ctx.lineWidth = 1 + (i % 3);
    const yBase = (i / 64) * 256;
    ctx.beginPath();
    ctx.moveTo(0, yBase);
    for (let x = 0; x <= 256; x += 32) {
      const wave = Math.sin(x * 0.04 + i * 0.7) * 4;
      ctx.lineTo(x, yBase + wave);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.012, 0.012);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const Viewport3D: React.FC<Viewport3DProps> = ({
  panels,
  jointedPanels,
  layers,
  activeLayerId,
  seams,
  joints,
  thicknessMm,
  activeTool,
  showInterlockGizmos,
  fingerCount,
  selectedPanelId,
  selectedSeamId,
  explodeAmount,
  cameraPresetTrigger,
  onSelectPanel,
  onSelectSeam,
  onAddPanels,
  onUpdatePanel,
  onSetTool,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [hoverSeam, setHoverSeam] = useState<HoverSeamBadge | null>(null);
  const [drawHud, setDrawHud] = useState<DrawHudInfo | null>(null);
  const [polyPointCount, setPolyPointCount] = useState(0);

  // Refs to keep Three.js callbacks synced with latest React props without recreating canvas
  const propsRef = useRef({
    panels,
    jointedPanels,
    layers,
    activeLayerId,
    seams,
    joints,
    thicknessMm,
    activeTool,
    showInterlockGizmos,
    fingerCount,
    selectedPanelId,
    selectedSeamId,
    explodeAmount,
    onSelectPanel,
    onSelectSeam,
    onAddPanels,
    onUpdatePanel,
    onSetTool,
  });
  propsRef.current = {
    panels,
    jointedPanels,
    layers,
    activeLayerId,
    seams,
    joints,
    thicknessMm,
    activeTool,
    showInterlockGizmos,
    fingerCount,
    selectedPanelId,
    selectedSeamId,
    explodeAmount,
    onSelectPanel,
    onSelectSeam,
    onAddPanels,
    onUpdatePanel,
    onSetTool,
  };

  const sceneRefs = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    panelsGroup: THREE.Group;
    seamsGroup: THREE.Group;
    previewGroup: THREE.Group;
    requestRender: () => void;
    cameraGoalPos: THREE.Vector3 | null;
    cameraGoalTarget: THREE.Vector3 | null;
    explodeCurrent: number;
    materialsCache: Map<string, THREE.MeshStandardMaterial>;
  } | null>(null);

  // Initialize Three.js Scene once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('تعذر تهيئة عارض WebGL ثلاثي الأبعاد في هذا المتصفح.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 600);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0d1117);
    scene.fog = new THREE.FogExp2(0x0d1117, 0.00075);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      42,
      (container.clientWidth || 800) / (container.clientHeight || 600),
      1,
      5000
    );
    camera.position.set(230, 195, 255);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 40;
    controls.maxDistance = 1400;
    controls.target.set(0, 55, 0);
    controls.update();

    // 3-Point Studio CAD Lighting
    const hemiLight = new THREE.HemisphereLight(0xcbe4ff, 0x1a1e26, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 1.85);
    keyLight.position.set(220, 340, 200);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 50;
      keyLight.shadow.camera.far = 900;
      const d = 240;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7cc4fa, 0.65);
    rimLight.position.set(-220, 160, -240);
    scene.add(rimLight);

    // Precision CAD Grid (400 x 400 mm, 10mm subdivisions)
    const gridHelper = new THREE.GridHelper(500, 50, 0x2b3648, 0x19202b);
    gridHelper.position.y = -0.3;
    scene.add(gridHelper);

    // Subtle ground shadow receiver
    const groundMat = new THREE.ShadowMaterial({ opacity: 0.28 });
    const groundPlaneMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(600, 600),
      groundMat
    );
    groundPlaneMesh.rotation.x = -Math.PI / 2;
    groundPlaneMesh.position.y = -0.35;
    groundPlaneMesh.receiveShadow = true;
    scene.add(groundPlaneMesh);

    // Colored Axis Reference Lines (Red=X, Blue=Z, subtle)
    const makeAxisLine = (a: Vec3, b: Vec3, color: number) => {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(a.x, a.y, a.z),
        new THREE.Vector3(b.x, b.y, b.z),
      ]);
      return new THREE.Line(
        geo,
        new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.45 })
      );
    };
    scene.add(makeAxisLine({ x: -250, y: 0.1, z: 0 }, { x: 250, y: 0.1, z: 0 }, 0xef4444));
    scene.add(makeAxisLine({ x: 0, y: 0.1, z: -250 }, { x: 0, y: 0.1, z: 250 }, 0x3b82f6));

    const panelsGroup = new THREE.Group();
    const seamsGroup = new THREE.Group();
    const previewGroup = new THREE.Group();
    scene.add(panelsGroup);
    scene.add(seamsGroup);
    scene.add(previewGroup);

    // Material textures cache
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const birchTex = createWoodTexture('#D9B382', '#9D6E3E');
    birchTex.anisotropy = maxAniso;
    const walnutTex = createWoodTexture('#7C4D30', '#452412');
    walnutTex.anisotropy = maxAniso;
    const mdfTex = createWoodTexture('#A58362', '#8B6B4A');
    mdfTex.anisotropy = maxAniso;

    const materialsCache = new Map<string, THREE.MeshStandardMaterial>();
    for (const opt of MATERIAL_OPTIONS) {
      const map =
        opt.id === 'birch'
          ? birchTex
          : opt.id === 'walnut'
          ? walnutTex
          : opt.id === 'mdf'
          ? mdfTex
          : null;
      const isTransparent = opt.id === 'acrylic_clear' || opt.id === 'acrylic_amber';
      materialsCache.set(
        opt.id,
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(opt.color),
          map,
          roughness: opt.roughness,
          metalness: opt.metalness,
          transparent: isTransparent,
          opacity: opt.id === 'acrylic_clear' ? 0.62 : opt.id === 'acrylic_amber' ? 0.88 : 1,
        })
      );
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Coalesced on-demand render loop
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const poll = () => {
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        renderDirty = false;
        const now = performance.now();
        const delta = Math.min((now - lastTime) / 1000, 0.1);
        lastTime = now;

        const ref = sceneRefs.current;
        let needsAnother = false;

        if (ref) {
          // Smooth camera preset transition
          if (ref.cameraGoalPos && ref.cameraGoalTarget) {
            camera.position.x = THREE.MathUtils.damp(camera.position.x, ref.cameraGoalPos.x, 8, delta);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, ref.cameraGoalPos.y, 8, delta);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, ref.cameraGoalPos.z, 8, delta);
            controls.target.x = THREE.MathUtils.damp(controls.target.x, ref.cameraGoalTarget.x, 8, delta);
            controls.target.y = THREE.MathUtils.damp(controls.target.y, ref.cameraGoalTarget.y, 8, delta);
            controls.target.z = THREE.MathUtils.damp(controls.target.z, ref.cameraGoalTarget.z, 8, delta);

            if (
              camera.position.distanceTo(ref.cameraGoalPos) < 0.8 &&
              controls.target.distanceTo(ref.cameraGoalTarget) < 0.8
            ) {
              camera.position.copy(ref.cameraGoalPos);
              controls.target.copy(ref.cameraGoalTarget);
              ref.cameraGoalPos = null;
              ref.cameraGoalTarget = null;
            } else {
              needsAnother = true;
            }
          }

          // Smooth explode/unfold interpolation
          const targetExplode = propsRef.current.explodeAmount;
          if (Math.abs(ref.explodeCurrent - targetExplode) > 0.002) {
            ref.explodeCurrent = THREE.MathUtils.damp(ref.explodeCurrent, targetExplode, 9, delta);
            applyExplodeTransform(ref.panelsGroup, ref.explodeCurrent);
            needsAnother = true;
          }
        }

        if (controls.enableDamping) {
          const moved = controls.update();
          if (moved) needsAnother = true;
        } else {
          controls.update();
        }

        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsAnother) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    sceneRefs.current = {
      scene,
      camera,
      renderer,
      controls,
      panelsGroup,
      seamsGroup,
      previewGroup,
      requestRender,
      cameraGoalPos: null,
      cameraGoalTarget: null,
      explodeCurrent: propsRef.current.explodeAmount,
      materialsCache,
    };

    const onControlChange = () => requestRender();
    const onControlStart = () => {
      if (sceneRefs.current) {
        sceneRefs.current.cameraGoalPos = null;
        sceneRefs.current.cameraGoalTarget = null;
      }
    };
    controls.addEventListener('change', onControlChange);
    controls.addEventListener('start', onControlStart);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 800;
      const h = container.clientHeight || 600;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);

    const canvasEl = renderer.domElement;
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('تم إيقاف سياق WebGL مؤقتاً.');
    };
    const onContextRestored = () => {
      setWebglError(null);
      requestRender();
    };
    canvasEl.addEventListener('webglcontextlost', onContextLost);
    canvasEl.addEventListener('webglcontextrestored', onContextRestored);

    // Interactive Pointer Handling for Hew3D Drawing & In-Scene Interlocking
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    // Drawing state
    let dragMode: 'none' | 'rect' | 'push_pull' | 'tilt' = 'none';
    let rectStart3D: THREE.Vector3 | null = null;
    let activeDrawPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    let activeBasis: { uAxis: Vec3; vAxis: Vec3; normal: Vec3 } = {
      uAxis: { x: 1, y: 0, z: 0 },
      vAxis: { x: 0, y: 0, z: -1 },
      normal: { x: 0, y: 1, z: 0 },
    };
    let polyPoints3D: THREE.Vector3[] = [];
    let pushTargetPanel: Panel | null = null;
    let pushStartY = 0;
    let pushHeight = 80;
    let tiltTargetPanel: Panel | null = null;
    let tiltStartY = 0;
    let tiltBaseAngle = 0;
    let hoveredSeamId: string | null = null;
    let lastHoverRaycast = 0;

    const updateMouseNDC = (ev: PointerEvent) => {
      const rect = canvasEl.getBoundingClientRect();
      mouse.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const snapVal = (v: number, step = 10) => Math.round(v / step) * step;

    const projectWorldToScreen = (w: THREE.Vector3) => {
      const rect = canvasEl.getBoundingClientRect();
      const v = w.clone().project(camera);
      return {
        x: ((v.x + 1) / 2) * rect.width,
        y: (-(v.y - 1) / 2) * rect.height,
      };
    };

    const clearPreview = () => {
      while (previewGroup.children.length > 0) {
        const ch = previewGroup.children[0];
        previewGroup.remove(ch);
        if ((ch as THREE.Mesh).geometry) (ch as THREE.Mesh).geometry.dispose();
      }
      setDrawHud(null);
      requestRender();
    };

    const renderRectPreview = (p0: THREE.Vector3, p1: THREE.Vector3, basis: { uAxis: Vec3; vAxis: Vec3; normal: Vec3 }) => {
      while (previewGroup.children.length > 0) {
        const ch = previewGroup.children[0];
        previewGroup.remove(ch);
        if ((ch as THREE.Mesh).geometry) (ch as THREE.Mesh).geometry.dispose();
      }
      const d = sub3({ x: p1.x, y: p1.y, z: p1.z }, { x: p0.x, y: p0.y, z: p0.z });
      const u = dot3(d, basis.uAxis);
      const v = dot3(d, basis.vAxis);
      const c0 = p0;
      const c1 = new THREE.Vector3(p0.x + basis.uAxis.x * u, p0.y + basis.uAxis.y * u, p0.z + basis.uAxis.z * u);
      const c2 = p1;
      const c3 = new THREE.Vector3(p0.x + basis.vAxis.x * v, p0.y + basis.vAxis.y * v, p0.z + basis.vAxis.z * v);

      const lineGeo = new THREE.BufferGeometry().setFromPoints([c0, c1, c2, c3, c0]);
      const line = new THREE.Line(
        lineGeo,
        new THREE.LineBasicMaterial({ color: 0x38bdf8 })
      );
      previewGroup.add(line);

      const quadGeo = new THREE.BufferGeometry().setFromPoints([c0, c1, c2, c0, c2, c3]);
      quadGeo.computeVertexNormals();
      const quad = new THREE.Mesh(
        quadGeo,
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.22,
          side: THREE.DoubleSide,
        })
      );
      previewGroup.add(quad);

      const mid = c0.clone().add(c2).multiplyScalar(0.5);
      const scr = projectWorldToScreen(mid);
      setDrawHud({
        label: `${Math.abs(Math.round(u))} × ${Math.abs(Math.round(v))} مم`,
        screenX: scr.x,
        screenY: scr.y,
      });
      requestRender();
    };

    const renderPolyPreview = (pts: THREE.Vector3[], cursorPt: THREE.Vector3 | null) => {
      while (previewGroup.children.length > 0) {
        const ch = previewGroup.children[0];
        previewGroup.remove(ch);
        if ((ch as THREE.Mesh).geometry) (ch as THREE.Mesh).geometry.dispose();
      }
      const allPts = cursorPt ? [...pts, cursorPt] : [...pts];
      if (allPts.length >= 2) {
        const geo = new THREE.BufferGeometry().setFromPoints(allPts);
        previewGroup.add(
          new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x38bdf8 }))
        );
      }
      allPts.forEach((pt, idx) => {
        const sphere = new THREE.Mesh(
          new THREE.SphereGeometry(idx === 0 && pts.length >= 3 ? 3.5 : 2.2, 12, 12),
          new THREE.MeshBasicMaterial({
            color: idx === 0 && pts.length >= 3 ? 0x22c55e : 0xf59e0b,
          })
        );
        sphere.position.copy(pt);
        previewGroup.add(sphere);
      });
      if (pts.length > 0 && cursorPt) {
        const last = pts[pts.length - 1];
        const segLen = Math.round(last.distanceTo(cursorPt));
        const scr = projectWorldToScreen(cursorPt);
        setDrawHud({
          label: `${segLen} مم · اضغط على النقطة الخضراء أو انقر مرتين للإغلاق`,
          screenX: scr.x,
          screenY: scr.y,
        });
      }
      requestRender();
    };

    const getHitOnGroundOrPanels = (ev: PointerEvent): { point: THREE.Vector3; basis: { uAxis: Vec3; vAxis: Vec3; normal: Vec3 } } | null => {
      updateMouseNDC(ev);
      raycaster.setFromCamera(mouse, camera);
      const panelHits = raycaster.intersectObjects(panelsGroup.children, false);
      if (panelHits.length > 0 && panelHits[0].face) {
        const hit = panelHits[0];
        const pId = hit.object.userData.panelId as string;
        const found = propsRef.current.panels.find((p) => p.id === pId);
        if (found) {
          return {
            point: hit.point,
            basis: { uAxis: found.uAxis, vAxis: found.vAxis, normal: found.normal },
          };
        }
      }
      const pt = new THREE.Vector3();
      if (raycaster.ray.intersectPlane(groundPlane, pt)) {
        pt.x = snapVal(pt.x, 10);
        pt.z = snapVal(pt.z, 10);
        pt.y = 0;
        return {
          point: pt,
          basis: {
            uAxis: { x: 1, y: 0, z: 0 },
            vAxis: { x: 0, y: 0, z: -1 },
            normal: { x: 0, y: 1, z: 0 },
          },
        };
      }
      return null;
    };

    const onPointerDown = (ev: PointerEvent) => {
      if (ev.button !== 0) return;
      const { activeTool: tool, showInterlockGizmos: showGizmos } = propsRef.current;
      updateMouseNDC(ev);
      raycaster.setFromCamera(mouse, camera);

      // 1. Check Interlock Seam Clicks first when in interlock mode or gizmos visible
      if (tool === 'interlock' || showGizmos) {
        const seamHits = raycaster.intersectObjects(seamsGroup.children, false);
        if (seamHits.length > 0) {
          const seamId = seamHits[0].object.userData.seamId as string;
          const seam = propsRef.current.seams.find((s) => s.id === seamId);
          if (seam) {
            propsRef.current.onSelectSeam(seam);
            return;
          }
        }
      }

      if (tool === 'select') {
        const panelHits = raycaster.intersectObjects(panelsGroup.children, false);
        if (panelHits.length > 0) {
          const pId = panelHits[0].object.userData.panelId as string;
          propsRef.current.onSelectPanel(pId);
        } else {
          propsRef.current.onSelectPanel(null);
        }
        return;
      }

      if (tool === 'rectangle') {
        const hit = getHitOnGroundOrPanels(ev);
        if (!hit) return;
        controls.enabled = false;
        dragMode = 'rect';
        rectStart3D = hit.point.clone();
        activeBasis = hit.basis;
        activeDrawPlane.setFromNormalAndCoplanarPoint(
          new THREE.Vector3(hit.basis.normal.x, hit.basis.normal.y, hit.basis.normal.z),
          hit.point
        );
        return;
      }

      if (tool === 'polygon') {
        if (polyPoints3D.length === 0) {
          const hit = getHitOnGroundOrPanels(ev);
          if (!hit) return;
          activeBasis = hit.basis;
          activeDrawPlane.setFromNormalAndCoplanarPoint(
            new THREE.Vector3(hit.basis.normal.x, hit.basis.normal.y, hit.basis.normal.z),
            hit.point
          );
          polyPoints3D.push(hit.point.clone());
          setPolyPointCount(1);
          renderPolyPreview(polyPoints3D, null);
        } else {
          const pt = new THREE.Vector3();
          if (!raycaster.ray.intersectPlane(activeDrawPlane, pt)) return;
          // Snap to grid on XZ if ground plane
          if (Math.abs(activeBasis.normal.y) > 0.99) {
            pt.x = snapVal(pt.x, 10);
            pt.z = snapVal(pt.z, 10);
          }
          // Close if near first point
          if (polyPoints3D.length >= 3 && pt.distanceTo(polyPoints3D[0]) < 14) {
            finishPolygon();
          } else {
            polyPoints3D.push(pt.clone());
            setPolyPointCount(polyPoints3D.length);
            renderPolyPreview(polyPoints3D, null);
          }
        }
        return;
      }

      if (tool === 'push_pull') {
        const panelHits = raycaster.intersectObjects(panelsGroup.children, false);
        if (panelHits.length > 0) {
          const pId = panelHits[0].object.userData.panelId as string;
          const found = propsRef.current.panels.find((p) => p.id === pId);
          if (found) {
            controls.enabled = false;
            dragMode = 'push_pull';
            pushTargetPanel = found;
            pushStartY = ev.clientY;
            pushHeight = 80;
            propsRef.current.onSelectPanel(found.id);
            setDrawHud({
              label: `سحب لأعلى: ${pushHeight} مم`,
              screenX: ev.clientX - canvasEl.getBoundingClientRect().left,
              screenY: ev.clientY - canvasEl.getBoundingClientRect().top - 24,
            });
          }
        }
        return;
      }

      if (tool === 'tilt_rotate') {
        const panelHits = raycaster.intersectObjects(panelsGroup.children, false);
        if (panelHits.length > 0) {
          const pId = panelHits[0].object.userData.panelId as string;
          const found = propsRef.current.panels.find((p) => p.id === pId);
          if (found) {
            controls.enabled = false;
            dragMode = 'tilt';
            tiltTargetPanel = found;
            tiltStartY = ev.clientY;
            tiltBaseAngle = 0;
            propsRef.current.onSelectPanel(found.id);
          }
        }
      }
    };

    const finishPolygon = () => {
      if (polyPoints3D.length < 3) {
        polyPoints3D = [];
        setPolyPointCount(0);
        clearPreview();
        return;
      }
      const origin = {
        x: polyPoints3D.reduce((s, p) => s + p.x, 0) / polyPoints3D.length,
        y: polyPoints3D.reduce((s, p) => s + p.y, 0) / polyPoints3D.length,
        z: polyPoints3D.reduce((s, p) => s + p.z, 0) / polyPoints3D.length,
      };
      const outline: Vec2[] = polyPoints3D.map((pt) =>
        world3ToLocal2({ x: pt.x, y: pt.y, z: pt.z }, origin, activeBasis.uAxis, activeBasis.vAxis)
      );
      const newPanel: Panel = {
        id: `poly_${Date.now().toString(36)}`,
        name: `مضلع مرسوم ${propsRef.current.panels.length + 1}`,
        layerId: propsRef.current.activeLayerId,
        origin,
        uAxis: activeBasis.uAxis,
        vAxis: activeBasis.vAxis,
        normal: activeBasis.normal,
        outline,
        holes: [],
      };
      propsRef.current.onAddPanels([newPanel]);
      propsRef.current.onSelectPanel(newPanel.id);
      polyPoints3D = [];
      setPolyPointCount(0);
      clearPreview();
    };

    const onDblClick = () => {
      if (propsRef.current.activeTool === 'polygon' && polyPoints3D.length >= 3) {
        finishPolygon();
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      const { activeTool: tool, showInterlockGizmos: showGizmos } = propsRef.current;

      if (dragMode === 'rect' && rectStart3D) {
        updateMouseNDC(ev);
        raycaster.setFromCamera(mouse, camera);
        const pt = new THREE.Vector3();
        if (raycaster.ray.intersectPlane(activeDrawPlane, pt)) {
          if (Math.abs(activeBasis.normal.y) > 0.99) {
            pt.x = snapVal(pt.x, 10);
            pt.z = snapVal(pt.z, 10);
          }
          renderRectPreview(rectStart3D, pt, activeBasis);
        }
        return;
      }

      if (dragMode === 'push_pull' && pushTargetPanel) {
        const dy = pushStartY - ev.clientY;
        pushHeight = Math.max(20, Math.min(300, Math.round((80 + dy * 0.8) / 5) * 5));
        const rect = canvasEl.getBoundingClientRect();
        setDrawHud({
          label: `ارتفاع البثق (Push/Pull): ${pushHeight} مم`,
          screenX: ev.clientX - rect.left,
          screenY: ev.clientY - rect.top - 24,
        });
        return;
      }

      if (dragMode === 'tilt' && tiltTargetPanel) {
        const dy = tiltStartY - ev.clientY;
        const deltaDeg = Math.round((dy * 0.5) / 5) * 5;
        const diff = deltaDeg - tiltBaseAngle;
        if (Math.abs(diff) >= 5) {
          tiltBaseAngle = deltaDeg;
          const rad = (diff * Math.PI) / 180;
          const updated: Panel = {
            ...tiltTargetPanel,
            vAxis: norm3(rotateVec3AroundAxis(tiltTargetPanel.vAxis, tiltTargetPanel.uAxis, rad)),
            normal: norm3(rotateVec3AroundAxis(tiltTargetPanel.normal, tiltTargetPanel.uAxis, rad)),
          };
          tiltTargetPanel = updated;
          propsRef.current.onUpdatePanel(updated);
        }
        const rect = canvasEl.getBoundingClientRect();
        setDrawHud({
          label: `إمالة اللوح: ${tiltBaseAngle > 0 ? '+' : ''}${tiltBaseAngle}°`,
          screenX: ev.clientX - rect.left,
          screenY: ev.clientY - rect.top - 24,
        });
        return;
      }

      if (tool === 'polygon' && polyPoints3D.length > 0) {
        updateMouseNDC(ev);
        raycaster.setFromCamera(mouse, camera);
        const pt = new THREE.Vector3();
        if (raycaster.ray.intersectPlane(activeDrawPlane, pt)) {
          if (Math.abs(activeBasis.normal.y) > 0.99) {
            pt.x = snapVal(pt.x, 10);
            pt.z = snapVal(pt.z, 10);
          }
          renderPolyPreview(polyPoints3D, pt);
        }
        return;
      }

      // Throttled raycast for seam hover highlight
      const now = performance.now();
      if (now - lastHoverRaycast < 40) return;
      lastHoverRaycast = now;

      if (tool === 'interlock' || showGizmos) {
        updateMouseNDC(ev);
        raycaster.setFromCamera(mouse, camera);
        const seamHits = raycaster.intersectObjects(seamsGroup.children, false);
        if (seamHits.length > 0) {
          const hitObj = seamHits[0].object;
          const seamId = hitObj.userData.seamId as string;
          const seam = propsRef.current.seams.find((s) => s.id === seamId);
          if (seam) {
            if (hoveredSeamId !== seamId) {
              hoveredSeamId = seamId;
              highlightSeamMeshes(seamsGroup, seamId, propsRef.current.selectedSeamId);
              requestRender();
            }
            const pA = propsRef.current.panels.find((p) => p.id === seam.panelAId);
            const pB = propsRef.current.panels.find((p) => p.id === seam.panelBId);
            const existing = propsRef.current.joints.find((j) => j.seamId === seam.id);
            const rect = canvasEl.getBoundingClientRect();
            setHoverSeam({
              seam,
              panelAName: pA?.name ?? 'لوح 1',
              panelBName: pB?.name ?? 'لوح 2',
              hasJoint: Boolean(existing),
              existingCount: existing?.fingerCount,
              screenX: ev.clientX - rect.left,
              screenY: ev.clientY - rect.top - 16,
            });
            canvasEl.style.cursor = 'pointer';
            return;
          }
        }
        if (hoveredSeamId !== null) {
          hoveredSeamId = null;
          highlightSeamMeshes(seamsGroup, null, propsRef.current.selectedSeamId);
          setHoverSeam(null);
          requestRender();
        }
      } else if (hoverSeam !== null) {
        setHoverSeam(null);
      }

      canvasEl.style.cursor =
        tool === 'rectangle' || tool === 'polygon' ? 'crosshair' : 'grab';
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (dragMode === 'rect' && rectStart3D) {
        controls.enabled = true;
        updateMouseNDC(ev);
        raycaster.setFromCamera(mouse, camera);
        const pt = new THREE.Vector3();
        if (raycaster.ray.intersectPlane(activeDrawPlane, pt)) {
          if (Math.abs(activeBasis.normal.y) > 0.99) {
            pt.x = snapVal(pt.x, 10);
            pt.z = snapVal(pt.z, 10);
          }
          const d = sub3({ x: pt.x, y: pt.y, z: pt.z }, { x: rectStart3D.x, y: rectStart3D.y, z: rectStart3D.z });
          const u = dot3(d, activeBasis.uAxis);
          const v = dot3(d, activeBasis.vAxis);
          if (Math.abs(u) >= 20 && Math.abs(v) >= 20) {
            const origin = add3(
              { x: rectStart3D.x, y: rectStart3D.y, z: rectStart3D.z },
              add3(scale3(activeBasis.uAxis, u * 0.5), scale3(activeBasis.vAxis, v * 0.5))
            );
            const panel = makeRectPanel(
              `rect_${Date.now().toString(36)}`,
              `لوح مستطيل ${propsRef.current.panels.length + 1}`,
              propsRef.current.activeLayerId,
              origin,
              activeBasis.uAxis,
              activeBasis.vAxis,
              Math.abs(u),
              Math.abs(v)
            );
            propsRef.current.onAddPanels([panel]);
            propsRef.current.onSelectPanel(panel.id);
          }
        }
        rectStart3D = null;
        dragMode = 'none';
        clearPreview();
        return;
      }

      if (dragMode === 'push_pull' && pushTargetPanel) {
        controls.enabled = true;
        // Extrude clicked horizontal panel into a 3D hollow laser-cuttable shell
        const p = pushTargetPanel;
        if (Math.abs(p.normal.y) > 0.85) {
          const polyXZ = p.outline.map((pt) => {
            const w = add3(
              p.origin,
              add3(scale3(p.uAxis, pt.x), scale3(p.vAxis, pt.y))
            );
            return { x: w.x, y: w.z };
          });
          const extruded = extrudePolygonToPanels(
            polyXZ,
            pushHeight,
            propsRef.current.activeLayerId,
            `هيكل ${propsRef.current.panels.length + 1}`,
            false,
            0
          );
          // Skip replacing base if identical, just add walls + optional top
          const walls = extruded.slice(1);
          propsRef.current.onAddPanels(walls);
        }
        pushTargetPanel = null;
        dragMode = 'none';
        setDrawHud(null);
        return;
      }

      if (dragMode === 'tilt') {
        controls.enabled = true;
        tiltTargetPanel = null;
        dragMode = 'none';
        setDrawHud(null);
      }
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && polyPoints3D.length > 0) {
        polyPoints3D = [];
        setPolyPointCount(0);
        clearPreview();
      } else if (ev.key === 'Enter' && polyPoints3D.length >= 3) {
        finishPolygon();
      }
    };

    canvasEl.addEventListener('pointerdown', onPointerDown);
    canvasEl.addEventListener('pointermove', onPointerMove);
    canvasEl.addEventListener('pointerup', onPointerUp);
    canvasEl.addEventListener('dblclick', onDblClick);
    window.addEventListener('keydown', onKeyDown);

    requestRender();

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', onControlChange);
      controls.removeEventListener('start', onControlStart);
      canvasEl.removeEventListener('pointerdown', onPointerDown);
      canvasEl.removeEventListener('pointermove', onPointerMove);
      canvasEl.removeEventListener('pointerup', onPointerUp);
      canvasEl.removeEventListener('dblclick', onDblClick);
      canvasEl.removeEventListener('webglcontextlost', onContextLost);
      canvasEl.removeEventListener('webglcontextrestored', onContextRestored);
      window.removeEventListener('keydown', onKeyDown);

      birchTex.dispose();
      walnutTex.dispose();
      mdfTex.dispose();
      materialsCache.forEach((m) => m.dispose());
      controls.dispose();
      renderer.dispose();
      sceneRefs.current = null;
    };
  }, []);

  // Rebuild 3D Panel Meshes whenever geometry, thickness, layers, or selection changes
  useEffect(() => {
    const ref = sceneRefs.current;
    if (!ref) return;

    const { panelsGroup, materialsCache, requestRender } = ref;
    while (panelsGroup.children.length > 0) {
      const obj = panelsGroup.children[0] as THREE.Mesh;
      panelsGroup.remove(obj);
      if (obj.geometry) obj.geometry.dispose();
      obj.children.forEach((c) => {
        if ((c as THREE.LineSegments).geometry) (c as THREE.LineSegments).geometry.dispose();
        if ((c as THREE.LineSegments).material)
          ((c as THREE.LineSegments).material as THREE.Material).dispose();
      });
    }

    const layerMap = new Map(layers.map((l) => [l.id, l]));
    const jointedMap = new Map(jointedPanels.map((jp) => [jp.panelId, jp]));

    for (const panel of panels) {
      const layer = layerMap.get(panel.layerId);
      if (layer && !layer.visible) continue;

      const jp = jointedMap.get(panel.id);
      const outline = jp ? jp.outline : panel.outline;
      const holes = jp ? jp.holes : panel.holes;
      if (outline.length < 3) continue;

      try {
        const shape = new THREE.Shape();
        shape.moveTo(outline[0].x, outline[0].y);
        for (let i = 1; i < outline.length; i++) {
          shape.lineTo(outline[i].x, outline[i].y);
        }
        shape.closePath();

        for (const hole of holes) {
          if (hole.length < 3) continue;
          const hPath = new THREE.Path();
          hPath.moveTo(hole[0].x, hole[0].y);
          for (let i = 1; i < hole.length; i++) {
            hPath.lineTo(hole[i].x, hole[i].y);
          }
          hPath.closePath();
          shape.holes.push(hPath);
        }

        const geo = new THREE.ExtrudeGeometry(shape, {
          depth: thicknessMm,
          bevelEnabled: false,
          curveSegments: 8,
        });
        // Center thickness symmetrically around panel mid-plane
        geo.translate(0, 0, -thicknessMm * 0.5);

        const matKey: MaterialType = layer?.material ?? 'birch';
        const baseMat = materialsCache.get(matKey) ?? materialsCache.get('birch')!;
        const isSelected = panel.id === selectedPanelId;
        const mat = isSelected
          ? baseMat.clone()
          : baseMat;
        if (isSelected) {
          mat.emissive = new THREE.Color(0xf59e0b);
          mat.emissiveIntensity = 0.25;
        }

        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData = {
          panelId: panel.id,
          baseMatrix: buildPanelMatrix(panel),
          normal: new THREE.Vector3(panel.normal.x, panel.normal.y, panel.normal.z),
        };
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(mesh.userData.baseMatrix);

        // Crisp CAD edge lines
        const edgesGeo = new THREE.EdgesGeometry(geo, 22);
        const edgeColor = isSelected ? 0xf59e0b : 0x111827;
        const edgesLine = new THREE.LineSegments(
          edgesGeo,
          new THREE.LineBasicMaterial({
            color: edgeColor,
            transparent: true,
            opacity: isSelected ? 0.95 : 0.48,
          })
        );
        mesh.add(edgesLine);

        panelsGroup.add(mesh);
      } catch {
        // Ignore degenerate intermediate shapes
      }
    }

    applyExplodeTransform(panelsGroup, ref.explodeCurrent);
    requestRender();
  }, [panels, jointedPanels, layers, thicknessMm, selectedPanelId]);

  // Rebuild Interlocking Seam Gizmos directly in the 3D scene
  useEffect(() => {
    const ref = sceneRefs.current;
    if (!ref) return;

    const { seamsGroup, requestRender } = ref;
    while (seamsGroup.children.length > 0) {
      const obj = seamsGroup.children[0] as THREE.Mesh;
      seamsGroup.remove(obj);
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) (obj.material as THREE.Material).dispose();
    }

    const visible = activeTool === 'interlock' || showInterlockGizmos;
    seamsGroup.visible = visible;
    if (!visible) {
      requestRender();
      return;
    }

    const jointMap = new Map(joints.map((j) => [j.seamId, j]));
    const radius = Math.max(2.2, Math.min(4.8, thicknessMm * 0.45));

    for (const seam of seams) {
      const a = new THREE.Vector3(seam.start3D.x, seam.start3D.y, seam.start3D.z);
      const b = new THREE.Vector3(seam.end3D.x, seam.end3D.y, seam.end3D.z);
      const dir = b.clone().sub(a);
      const len = dir.length();
      if (len < 4) continue;

      const hasJoint = jointMap.has(seam.id);
      const isSelected = seam.id === selectedSeamId;

      const cylGeo = new THREE.CylinderGeometry(
        isSelected ? radius * 1.45 : radius,
        isSelected ? radius * 1.45 : radius,
        Math.max(len - 4, 2),
        10
      );
      const color = isSelected
        ? 0xfbbf24
        : hasJoint
        ? 0x10b981
        : 0x38bdf8;
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: isSelected ? 0.95 : hasJoint ? 0.85 : 0.72,
        depthTest: false,
      });

      const gizmo = new THREE.Mesh(cylGeo, mat);
      gizmo.renderOrder = 20;
      const mid = a.clone().add(b).multiplyScalar(0.5);
      gizmo.position.copy(mid);
      gizmo.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        dir.normalize()
      );
      gizmo.userData = {
        seamId: seam.id,
        hasJoint,
        baseColor: color,
      };
      seamsGroup.add(gizmo);
    }

    requestRender();
  }, [seams, joints, activeTool, showInterlockGizmos, selectedSeamId, thicknessMm]);

  // Trigger smooth camera preset transitions
  useEffect(() => {
    const ref = sceneRefs.current;
    if (!ref || !cameraPresetTrigger) return;
    const target = new THREE.Vector3(0, 55, 0);
    const pos = new THREE.Vector3(230, 195, 255);
    switch (cameraPresetTrigger.preset) {
      case 'top':
        pos.set(0, 340, 1);
        target.set(0, 0, 0);
        break;
      case 'front':
        pos.set(0, 75, 320);
        break;
      case 'right':
        pos.set(320, 75, 0);
        break;
      case 'iso':
      default:
        pos.set(230, 195, 255);
        break;
    }
    ref.cameraGoalPos = pos;
    ref.cameraGoalTarget = target;
    ref.requestRender();
  }, [cameraPresetTrigger]);

  // Trigger explode damping
  useEffect(() => {
    sceneRefs.current?.requestRender();
  }, [explodeAmount]);

  if (webglError) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#0D1117] text-slate-300 p-8 text-center">
        <div className="max-w-md border border-white/10 rounded-xl bg-[#161B24] p-6">
          <p className="text-base font-semibold text-amber-400 mb-2">عارض ثلاثي الأبعاد</p>
          <p className="text-sm text-slate-400">{webglError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden select-none">
      <div ref={mountRef} className="w-full h-full" />

      {/* Live Interlock Seam Hover Tooltip */}
      {hoverSeam && (
        <div
          className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full px-3 py-2 rounded-lg bg-[#11161E]/95 border border-white/15 shadow-xl text-xs whitespace-nowrap"
          style={{ left: hoverSeam.screenX, top: hoverSeam.screenY }}
        >
          <div className="font-semibold text-slate-100 mb-0.5">
            {hoverSeam.panelAName} ↔ {hoverSeam.panelBName}
          </div>
          <div className="flex items-center gap-2 text-slate-300 font-mono-num">
            <span>الزاوية: {hoverSeam.seam.angleDeg}°</span>
            <span>·</span>
            <span>الطول: {Math.round(hoverSeam.seam.length)} مم</span>
            <span>·</span>
            <span className={hoverSeam.hasJoint ? 'text-emerald-400' : 'text-sky-400'}>
              {hoverSeam.hasJoint
                ? `معشّق (${hoverSeam.existingCount} أسنان)`
                : `اضغط لعمل ${fingerCount} تعاشيق`}
            </span>
          </div>
        </div>
      )}

      {/* Live Drawing Measurement HUD */}
      {drawHud && (
        <div
          className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full px-2.5 py-1 rounded bg-[#11161E]/95 border border-sky-400/40 text-xs text-sky-200 font-mono-num whitespace-nowrap"
          style={{ left: drawHud.screenX, top: drawHud.screenY }}
        >
          {drawHud.label}
        </div>
      )}

      {/* Active Polygon Hint */}
      {activeTool === 'polygon' && polyPointCount > 0 && (
        <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-20 px-3 py-1.5 rounded-lg bg-[#161B24]/95 border border-sky-500/30 text-xs text-slate-200">
          نقاط المضلع: <span className="font-mono-num text-sky-400">{polyPointCount}</span> · انقر على النقطة الخضراء أو اضغط Enter للإغلاق (Esc للإلغاء)
        </div>
      )}
    </div>
  );
};

function buildPanelMatrix(panel: Panel): THREE.Matrix4 {
  const m = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(panel.uAxis.x, panel.uAxis.y, panel.uAxis.z),
    new THREE.Vector3(panel.vAxis.x, panel.vAxis.y, panel.vAxis.z),
    new THREE.Vector3(panel.normal.x, panel.normal.y, panel.normal.z)
  );
  m.setPosition(panel.origin.x, panel.origin.y, panel.origin.z);
  return m;
}

function applyExplodeTransform(panelsGroup: THREE.Group, amount: number) {
  const offsetDist = amount * 55;
  for (const child of panelsGroup.children) {
    const base = child.userData.baseMatrix as THREE.Matrix4 | undefined;
    const n = child.userData.normal as THREE.Vector3 | undefined;
    if (!base || !n) continue;
    child.matrix.copy(base);
    if (offsetDist > 0.01) {
      const pos = new THREE.Vector3().setFromMatrixPosition(base);
      const dir = pos.lengthSq() > 1 ? pos.clone().normalize() : n.clone();
      pos.addScaledVector(dir, offsetDist);
      child.matrix.setPosition(pos);
    }
  }
}

function highlightSeamMeshes(
  seamsGroup: THREE.Group,
  hoverId: string | null,
  selectedId: string | null
) {
  for (const child of seamsGroup.children) {
    const mesh = child as THREE.Mesh;
    const mat = mesh.material as THREE.MeshBasicMaterial;
    const id = mesh.userData.seamId as string;
    const baseColor = mesh.userData.baseColor as number;
    if (id === hoverId || id === selectedId) {
      mat.color.setHex(0xfef08a);
      mat.opacity = 1;
      mesh.scale.set(1.5, 1, 1.5);
    } else {
      mat.color.setHex(baseColor);
      mat.opacity = mesh.userData.hasJoint ? 0.85 : 0.72;
      mesh.scale.set(1, 1, 1);
    }
  }
}
