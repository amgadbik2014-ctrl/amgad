export type Vec2 = { x: number; y: number };
export type Vec3 = { x: number; y: number; z: number };

export type MaterialType = 'birch' | 'walnut' | 'acrylic_clear' | 'acrylic_amber' | 'mdf';

export type CadTool =
  | 'select'
  | 'rectangle'
  | 'polygon'
  | 'push_pull'
  | 'tilt_rotate'
  | 'interlock';

export type WorkspaceMode = 'hew_live' | 'design_3d' | 'unfold_laser' | 'plugin_export';

export interface Layer {
  id: string;
  name: string;
  color: string;
  visible: boolean;
  locked: boolean;
  material: MaterialType;
}

export interface Panel {
  id: string;
  name: string;
  layerId: string;
  /** Center/reference origin of the panel's local 2D plane in 3D world space (mm) */
  origin: Vec3;
  /** Unit vector along local +X */
  uAxis: Vec3;
  /** Unit vector along local +Y */
  vAxis: Vec3;
  /** Unit normal = uAxis x vAxis */
  normal: Vec3;
  /** Closed 2D polygon vertices in local (u, v) coordinates (mm) */
  outline: Vec2[];
  /** Optional interior cutout polygons (e.g. windows, decorative holes) */
  holes: Vec2[][];
}

export type SeamType = 'edge-to-edge' | 't-joint' | 'cross-lap';

export interface SeamCandidate {
  id: string;
  panelAId: string;
  panelBId: string;
  start3D: Vec3;
  end3D: Vec3;
  length: number;
  /** Dihedral angle between the two panels in degrees (0-180) */
  angleDeg: number;
  seamType: SeamType;
  /** Edge index on panel A if applicable (-1 for interior) */
  edgeIndexA: number;
  /** Edge index on panel B if applicable (-1 for interior) */
  edgeIndexB: number;
}

export interface FingerJointConfig {
  id: string;
  seamId: string;
  panelAId: string;
  panelBId: string;
  fingerCount: number;
  invertOrder: boolean;
  angleDeg: number;
  seamType: SeamType;
}

export interface JointedPanel2D {
  panelId: string;
  name: string;
  layerId: string;
  layerColor: string;
  material: MaterialType;
  outline: Vec2[];
  holes: Vec2[][];
  width: number;
  height: number;
  areaMm2: number;
  cutLengthMm: number;
}

export interface NestedPart {
  panelId: string;
  name: string;
  layerColor: string;
  x: number;
  y: number;
  rotated90: boolean;
  width: number;
  height: number;
  outline: Vec2[];
  holes: Vec2[][];
  cutLengthMm: number;
}

export interface LaserBedPreset {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
}

export const LASER_BED_PRESETS: LaserBedPreset[] = [
  { id: 'k40', label: '400 × 300 مم', widthMm: 400, heightMm: 300 },
  { id: '6040', label: '600 × 400 مم', widthMm: 600, heightMm: 400 },
  { id: '9060', label: '900 × 600 مم', widthMm: 900, heightMm: 600 },
  { id: '1390', label: '1300 × 900 مم', widthMm: 1300, heightMm: 900 },
];

export const MATERIAL_OPTIONS: { id: MaterialType; label: string; color: string; roughness: number; metalness: number }[] = [
  { id: 'birch', label: 'خشب بتولا (Birch)', color: '#D9B382', roughness: 0.72, metalness: 0.02 },
  { id: 'walnut', label: 'خشب جوز (Walnut)', color: '#7C4D30', roughness: 0.68, metalness: 0.04 },
  { id: 'mdf', label: 'MDF مضغوط', color: '#A58362', roughness: 0.85, metalness: 0.0 },
  { id: 'acrylic_amber', label: 'أكريليك كهرماني', color: '#E07A22', roughness: 0.14, metalness: 0.08 },
  { id: 'acrylic_clear', label: 'أكريليك ثلجي', color: '#94C5E8', roughness: 0.12, metalness: 0.05 },
];
