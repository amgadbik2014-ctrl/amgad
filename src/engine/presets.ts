import { makeRectPanel } from './jointGeometry';
import { add3, buildBasisFromNormal, cross3, dot3, norm3, scale3, sub3 } from './math3d';
import { FingerJointConfig, Layer, Panel, Vec2, Vec3 } from './types';

export interface ProjectPreset {
  id: string;
  name: string;
  subtitle: string;
  layers: Layer[];
  panels: Panel[];
  joints: FingerJointConfig[];
}

function makeHexLanternPreset(): ProjectPreset {
  const layers: Layer[] = [
    {
      id: 'layer_outer',
      name: 'الطبقة 1 · الهيكل السداسي',
      color: '#F59E0B',
      visible: true,
      locked: false,
      material: 'birch',
    },
    {
      id: 'layer_roof',
      name: 'الطبقة 2 · القبة المائلة (55°)',
      color: '#38BDF8',
      visible: true,
      locked: false,
      material: 'walnut',
    },
    {
      id: 'layer_inner',
      name: 'الطبقة 3 · الرفوف الداخلية',
      color: '#34D399',
      visible: true,
      locked: false,
      material: 'acrylic_amber',
    },
  ];

  const panels: Panel[] = [];
  const R = 75;
  const H = 105;
  const hexVerts: Vec3[] = [];
  const hex2D: Vec2[] = [];

  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const x = R * Math.cos(a);
    const z = R * Math.sin(a);
    hexVerts.push({ x, y: 0, z });
    hex2D.push({ x, y: -z });
  }

  // Base Hexagon
  panels.push({
    id: 'hex_base',
    name: 'القاعدة السداسية',
    layerId: 'layer_outer',
    origin: { x: 0, y: 0, z: 0 },
    uAxis: { x: 1, y: 0, z: 0 },
    vAxis: { x: 0, y: 0, z: -1 },
    normal: { x: 0, y: 1, z: 0 },
    outline: hex2D,
    holes: [
      [
        { x: -22, y: -22 },
        { x: 22, y: -22 },
        { x: 22, y: 22 },
        { x: -22, y: 22 },
      ],
    ],
  });

  // 6 Vertical Side Walls (120° between adjacent walls, 90° to base)
  const topHexVerts: Vec3[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    topHexVerts.push({ x: R * Math.cos(a), y: H, z: R * Math.sin(a) });
  }

  for (let i = 0; i < 6; i++) {
    const p0 = hexVerts[i];
    const p1 = hexVerts[(i + 1) % 6];
    const edgeVec = sub3(p1, p0);
    const edgeLen = Math.hypot(edgeVec.x, edgeVec.z);
    const uAxis = norm3(edgeVec);
    const vAxis = { x: 0, y: 1, z: 0 };
    const normal = norm3(cross3(uAxis, vAxis));
    const origin = {
      x: (p0.x + p1.x) * 0.5,
      y: H * 0.5,
      z: (p0.z + p1.z) * 0.5,
    };

    // Decorative arched/diamond window cutout in alternating walls
    const holes: Vec2[][] =
      i % 2 === 0
        ? [
            [
              { x: -16, y: -20 },
              { x: 16, y: -20 },
              { x: 16, y: 18 },
              { x: 0, y: 30 },
              { x: -16, y: 18 },
            ],
          ]
        : [];

    panels.push(
      makeRectPanel(
        `hex_wall_${i}`,
        `جدار سداسي ${i + 1}`,
        'layer_outer',
        origin,
        uAxis,
        vAxis,
        edgeLen,
        H,
        holes
      )
    );
  }

  // Layer 2: Angled Roof Trapezoids (55° pitch inward to top ring R_top = 34mm at Y = H + 52)
  const rTop = 34;
  const roofH = H + 52;
  const roofTopVerts: Vec3[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    roofTopVerts.push({ x: rTop * Math.cos(a), y: roofH, z: rTop * Math.sin(a) });
  }

  for (let i = 0; i < 6; i++) {
    const b0 = topHexVerts[i];
    const b1 = topHexVerts[(i + 1) % 6];
    const t0 = roofTopVerts[i];
    const t1 = roofTopVerts[(i + 1) % 6];

    const midBot = scale3(add3(b0, b1), 0.5);
    const midTop = scale3(add3(t0, t1), 0.5);
    const uAxis = norm3(sub3(b1, b0));
    const slopeVec = sub3(midTop, midBot);
    const slopeLen = Math.hypot(slopeVec.x, slopeVec.y, slopeVec.z);
    const vAxis = norm3(slopeVec);
    const normal = norm3(cross3(uAxis, vAxis));
    const origin = scale3(add3(midBot, midTop), 0.5);

    const botLen = Math.hypot(b1.x - b0.x, b1.z - b0.z);
    const topLen = Math.hypot(t1.x - t0.x, t1.z - t0.z);

    panels.push({
      id: `hex_roof_${i}`,
      name: `سقف مائل ${i + 1}`,
      layerId: 'layer_roof',
      origin,
      uAxis,
      vAxis,
      normal,
      outline: [
        { x: -botLen * 0.5, y: -slopeLen * 0.5 },
        { x: botLen * 0.5, y: -slopeLen * 0.5 },
        { x: topLen * 0.5, y: slopeLen * 0.5 },
        { x: -topLen * 0.5, y: slopeLen * 0.5 },
      ],
      holes: [],
    });
  }

  // Top Cap Hexagon
  const topCap2D: Vec2[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    topCap2D.push({ x: rTop * Math.cos(a), y: -rTop * Math.sin(a) });
  }
  panels.push({
    id: 'hex_top_cap',
    name: 'غطاء القبة العلوي',
    layerId: 'layer_roof',
    origin: { x: 0, y: roofH, z: 0 },
    uAxis: { x: 1, y: 0, z: 0 },
    vAxis: { x: 0, y: 0, z: -1 },
    normal: { x: 0, y: 1, z: 0 },
    outline: topCap2D,
    holes: [
      [
        { x: -12, y: -12 },
        { x: 12, y: -12 },
        { x: 12, y: 12 },
        { x: -12, y: 12 },
      ],
    ],
  });

  // Layer 3: Internal multi-layer shelf + angled divider
  panels.push({
    id: 'inner_shelf',
    name: 'رف داخلي سداسي',
    layerId: 'layer_inner',
    origin: { x: 0, y: 52, z: 0 },
    uAxis: { x: 1, y: 0, z: 0 },
    vAxis: { x: 0, y: 0, z: -1 },
    normal: { x: 0, y: 1, z: 0 },
    outline: hex2D,
    holes: [
      [
        { x: -24, y: -24 },
        { x: 24, y: -24 },
        { x: 24, y: 24 },
        { x: -24, y: 24 },
      ],
    ],
  });

  return {
    id: 'hex_lantern',
    name: 'فانوس سداسي متعدد الطبقات',
    subtitle: 'زوايا 120° و 55° و 90° · 3 طبقات',
    layers,
    panels,
    joints: [],
  };
}

function makeAngledOrganizerPreset(): ProjectPreset {
  const layers: Layer[] = [
    {
      id: 'org_frame',
      name: 'الطبقة 1 · الإطار الخارجي',
      color: '#F59E0B',
      visible: true,
      locked: false,
      material: 'birch',
    },
    {
      id: 'org_dividers',
      name: 'الطبقة 2 · القواطع المائلة (45°)',
      color: '#38BDF8',
      visible: true,
      locked: false,
      material: 'walnut',
    },
    {
      id: 'org_tray',
      name: 'الطبقة 3 · الرف العلوي',
      color: '#34D399',
      visible: true,
      locked: false,
      material: 'acrylic_amber',
    },
  ];

  const W = 180;
  const D = 120;
  const HBack = 120;
  const HFront = 50;
  const slopeDx = D;
  const slopeDy = HBack - HFront;
  const slopeLen = Math.hypot(slopeDx, slopeDy);

  const panels: Panel[] = [];

  // Base
  panels.push(
    makeRectPanel(
      'org_base',
      'القاعدة الرئيسية',
      'org_frame',
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 0, z: -1 },
      W,
      D
    )
  );

  // Back wall
  panels.push(
    makeRectPanel(
      'org_back',
      'الجدار الخلفي',
      'org_frame',
      { x: 0, y: HBack * 0.5, z: -D * 0.5 },
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
      W,
      HBack
    )
  );

  // Front low wall
  panels.push(
    makeRectPanel(
      'org_front',
      'الجدار الأمامي',
      'org_frame',
      { x: 0, y: HFront * 0.5, z: D * 0.5 },
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
      W,
      HFront
    )
  );

  // Left & Right sloped trapezoid side walls
  const sidePoly: Vec2[] = [
    { x: -D * 0.5, y: 0 },
    { x: D * 0.5, y: 0 },
    { x: D * 0.5, y: HFront },
    { x: -D * 0.5, y: HBack },
  ];
  panels.push({
    id: 'org_left',
    name: 'الجانب الأيسر المائل',
    layerId: 'org_frame',
    origin: { x: -W * 0.5, y: 0, z: 0 },
    uAxis: { x: 0, y: 0, z: 1 },
    vAxis: { x: 0, y: 1, z: 0 },
    normal: { x: -1, y: 0, z: 0 },
    outline: sidePoly,
    holes: [],
  });
  panels.push({
    id: 'org_right',
    name: 'الجانب الأيمن المائل',
    layerId: 'org_frame',
    origin: { x: W * 0.5, y: 0, z: 0 },
    uAxis: { x: 0, y: 0, z: 1 },
    vAxis: { x: 0, y: 1, z: 0 },
    normal: { x: 1, y: 0, z: 0 },
    outline: sidePoly,
    holes: [],
  });

  // Sloped top lid panel meeting back & front at ~120° / 60°
  const slopeDir = norm3({ x: 0, y: HFront - HBack, z: D });
  const slopeBasis = buildBasisFromNormal(
    cross3({ x: 1, y: 0, z: 0 }, slopeDir),
    { x: 1, y: 0, z: 0 }
  );
  panels.push(
    makeRectPanel(
      'org_lid',
      'الغطاء المائل',
      'org_dividers',
      { x: 0, y: (HBack + HFront) * 0.5, z: 0 },
      slopeBasis.uAxis,
      slopeBasis.vAxis,
      W,
      slopeLen,
      [
        [
          { x: -55, y: -22 },
          { x: 55, y: -22 },
          { x: 55, y: 22 },
          { x: -55, y: 22 },
        ],
      ]
    )
  );

  // Internal 45° angled divider & straight divider
  panels.push({
    id: 'org_div_center',
    name: 'قاطع داخلي مستقيم',
    layerId: 'org_dividers',
    origin: { x: -30, y: 0, z: 0 },
    uAxis: { x: 0, y: 0, z: 1 },
    vAxis: { x: 0, y: 1, z: 0 },
    normal: { x: 1, y: 0, z: 0 },
    outline: sidePoly,
    holes: [],
  });

  // Upper horizontal shelf tray (T-joint to back & sides)
  panels.push(
    makeRectPanel(
      'org_shelf',
      'رف داخلي أوسط',
      'org_tray',
      { x: 30, y: 50, z: -15 },
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 0, z: -1 },
      120,
      90
    )
  );

  // Unused dot3 guard
  void dot3;

  return {
    id: 'angled_organizer',
    name: 'منظم مكتبي مائل (45° / 90°)',
    subtitle: 'ألواح مائلة وقواطع داخلية · 3 طبقات',
    layers,
    panels,
    joints: [],
  };
}

function makeCrossRibPreset(): ProjectPreset {
  const layers: Layer[] = [
    {
      id: 'rib_x',
      name: 'الطبقة 1 · الشرائح الطولية',
      color: '#F59E0B',
      visible: true,
      locked: false,
      material: 'birch',
    },
    {
      id: 'rib_z',
      name: 'الطبقة 2 · الشرائح المتقاطعة (60°)',
      color: '#38BDF8',
      visible: true,
      locked: false,
      material: 'walnut',
    },
  ];

  const panels: Panel[] = [];
  const offsets = [-45, 0, 45];

  offsets.forEach((zOff, idx) => {
    panels.push(
      makeRectPanel(
        `rib_a_${idx}`,
        `شريحة طولية ${idx + 1}`,
        'rib_x',
        { x: 0, y: 45, z: zOff },
        { x: 1, y: 0, z: 0 },
        { x: 0, y: 1, z: 0 },
        180,
        90
      )
    );
  });

  // Intersecting ribs at 65 degrees!
  const angleRad = (65 * Math.PI) / 180;
  const uRot = { x: Math.cos(angleRad), y: 0, z: Math.sin(angleRad) };
  const xOffsets = [-40, 0, 40];
  xOffsets.forEach((xOff, idx) => {
    panels.push(
      makeRectPanel(
        `rib_b_${idx}`,
        `شريحة مائلة 65° (${idx + 1})`,
        'rib_z',
        { x: xOff, y: 45, z: 0 },
        uRot,
        { x: 0, y: 1, z: 0 },
        170,
        90
      )
    );
  });

  return {
    id: 'cross_ribs',
    name: 'مجسم شرائح متقاطعة (65°)',
    subtitle: 'تعاشيق متقاطعة X-Slot · طبقتان',
    layers,
    panels,
    joints: [],
  };
}

function makeBlankPreset(): ProjectPreset {
  return {
    id: 'blank',
    name: 'مشروع جديد فارغ',
    subtitle: 'ابدأ الرسم الحر متعدد الطبقات',
    layers: [
      {
        id: 'layer_1',
        name: 'الطبقة 1 · الأساس',
        color: '#F59E0B',
        visible: true,
        locked: false,
        material: 'birch',
      },
      {
        id: 'layer_2',
        name: 'الطبقة 2 · الجدران',
        color: '#38BDF8',
        visible: true,
        locked: false,
        material: 'walnut',
      },
      {
        id: 'layer_3',
        name: 'الطبقة 3 · التفاصيل',
        color: '#34D399',
        visible: true,
        locked: false,
        material: 'acrylic_amber',
      },
    ],
    panels: [],
    joints: [],
  };
}

export const PROJECT_PRESETS: ProjectPreset[] = [
  makeHexLanternPreset(),
  makeAngledOrganizerPreset(),
  makeCrossRibPreset(),
  makeBlankPreset(),
];
