export const HEW_PLUGIN_MANIFEST = {
  manifest: 1,
  id: 'com.hewlaser.toolkit',
  name: {
    ar: 'أدوات الليزر والتعشيق',
    en: 'Laser Interlock & Unfold',
  },
  version: '1.0.0',
  description: {
    ar: 'تحديد سماكة الشكل (1-20 مم)، التعشيق التفاعلي بين أي لوحين لكل الزوايا، وفرد التصميم للتصدير بصيغ DXF و SVG لماكينات الليزر.',
    en: 'Global panel thickness (1-20mm), interactive multi-angle finger-joint interlocking between panels, and 2D unfolding to DXF/SVG for laser cutters.',
  },
  author: {
    name: 'HewLaser Community',
  },
  license: 'AGPL-3.0-only',
  api: 1,
  main: 'dist/background.js',
  permissions: ['model.read', 'model.write', 'view', 'files'],
  activation: ['on_command', 'on_surface_open', 'on_event'],
  activationReason: {
    ar: 'يقرأ الألواح المحددة في المشهد لتطبيق السماكة والتعشيق وتصدير ملفات القص بالليزر.',
    en: 'Reads selected panels in the scene to apply material thickness, finger joints, and laser-cut exports.',
  },
  contributes: {
    events: ['selection_changed', 'document_changed'],
    actions: [
      {
        id: 'open-laser-studio',
        label: {
          ar: 'أدوات الليزر والتعشيق',
          en: 'Laser Interlock & Unfold',
        },
        description: {
          ar: 'يفتح لوحة السماكة (1-20 مم)، التعشيق المباشر، والفرد لماكينات الليزر.',
          en: 'Opens thickness (1-20mm), live finger-joint interlocking, and laser unfolding.',
        },
        command: 'ui.open:main',
      },
      {
        id: 'interlock-selected',
        label: {
          ar: 'تعشيق اللوحين المحددين',
          en: 'Interlock Selected Panels',
        },
        description: {
          ar: 'يعمل تعشيقاً متبادلاً بين لوحين محددين في المشهد بأي زاوية.',
          en: 'Creates complementary finger joints between two selected panels at any angle.',
        },
        command: 'interlock_selected',
        when: 'selection.count >= 2',
      },
      {
        id: 'export-laser-dxf',
        label: {
          ar: 'تصدير فرد الليزر (DXF)',
          en: 'Export Laser Unfold (DXF)',
        },
        description: {
          ar: 'يفرد الألواح ويصدرها بصيغة DXF بالمليمتر لماكينات الليزر.',
          en: 'Unfolds panels and exports millimeter DXF for laser machines.',
        },
        command: 'export',
        args: { format: 'dxf' },
      },
      {
        id: 'export-laser-svg',
        label: {
          ar: 'تصدير فرد الليزر (SVG)',
          en: 'Export Laser Unfold (SVG)',
        },
        description: {
          ar: 'يفرد الألواح ويصدرها بصيغة SVG بمقاس 1:1 مليمتر.',
          en: 'Unfolds panels and exports 1:1 millimeter SVG.',
        },
        command: 'export',
        args: { format: 'svg' },
      },
    ],
    toolbars: [
      {
        id: 'laser-tools',
        label: {
          ar: 'أدوات الليزر',
          en: 'Laser Tools',
        },
        items: ['open-laser-studio', 'interlock-selected'],
      },
    ],
    menus: {
      tools: ['open-laser-studio', 'interlock-selected'],
      file: ['export-laser-dxf', 'export-laser-svg'],
    },
    windows: [
      {
        id: 'main',
        title: {
          ar: 'أدوات الليزر والتعشيق (HewLaser)',
          en: 'Laser Interlock & Unfold',
        },
        html: 'ui/index.html',
        min: [360, 440],
        default: [620, 680],
      },
    ],
    exportFormats: [
      {
        id: 'dxf',
        label: 'AutoCAD DXF for Laser (mm)',
        extension: 'dxf',
        command: 'export',
      },
      {
        id: 'svg',
        label: 'Vector SVG for Laser (mm)',
        extension: 'svg',
        command: 'export',
      },
    ],
    commands: [
      {
        id: 'inspect',
        class: 'read_only',
        summary: 'Reads model panels, thicknesses, selection, and multi-angle seams.',
        params: {
          type: 'object',
          properties: {
            thicknessMm: { type: 'number', minimum: 1, maximum: 20 },
          },
          additionalProperties: false,
        },
        result: {
          type: 'object',
          properties: {
            panels: {},
            seams: {},
            selectedIds: {},
            selectionSeamId: {},
          },
          additionalProperties: false,
        },
      },
      {
        id: 'set_thickness',
        class: 'mutating',
        summary: 'Sets global panel thickness between 1mm and 20mm across the model.',
        params: {
          type: 'object',
          properties: {
            thicknessMm: { type: 'number', minimum: 1, maximum: 20 },
          },
          required: ['thicknessMm'],
          additionalProperties: false,
        },
        result: {
          type: 'object',
          properties: {
            ok: {},
            updatedCount: {},
            thicknessMm: {},
            message: {},
          },
          additionalProperties: false,
        },
      },
      {
        id: 'interlock_pair',
        class: 'mutating',
        summary: 'Applies complementary interlocking finger joints between two panels at any angle.',
        params: {
          type: 'object',
          properties: {
            panelAId: { type: 'string' },
            panelBId: { type: 'string' },
            fingerCount: { type: 'integer', minimum: 2, maximum: 24 },
            thicknessMm: { type: 'number', minimum: 1, maximum: 20 },
            kerfMm: { type: 'number', minimum: 0, maximum: 0.5 },
            invertOrder: { type: 'boolean' },
          },
          required: ['panelAId', 'panelBId', 'fingerCount', 'thicknessMm'],
          additionalProperties: false,
        },
        result: {
          type: 'object',
          properties: {
            ok: {},
            cutsApplied: {},
            angleDeg: {},
            message: {},
          },
          additionalProperties: false,
        },
      },
      {
        id: 'interlock_selected',
        class: 'mutating',
        summary: 'Interlocks the two currently selected panels using the saved finger count and thickness.',
        params: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
        result: {
          type: 'object',
          properties: {
            ok: {},
            cutsApplied: {},
            angleDeg: {},
            message: {},
          },
          additionalProperties: false,
        },
      },
      {
        id: 'interlock_all',
        class: 'mutating',
        summary: 'Interlocks all detected multi-angle seams across all layers.',
        params: {
          type: 'object',
          properties: {
            fingerCount: { type: 'integer', minimum: 2, maximum: 24 },
            thicknessMm: { type: 'number', minimum: 1, maximum: 20 },
            kerfMm: { type: 'number', minimum: 0, maximum: 0.5 },
          },
          required: ['fingerCount', 'thicknessMm'],
          additionalProperties: false,
        },
        result: {
          type: 'object',
          properties: {
            ok: {},
            seamsProcessed: {},
            cutsApplied: {},
            message: {},
          },
          additionalProperties: false,
        },
      },
      {
        id: 'unfold_preview',
        class: 'read_only',
        summary: 'Unfolds and nests all jointed panels onto a flat laser bed for preview.',
        params: {
          type: 'object',
          properties: {
            bedWidthMm: { type: 'number', minimum: 100, maximum: 3000 },
            bedHeightMm: { type: 'number', minimum: 100, maximum: 3000 },
            marginMm: { type: 'number', minimum: 1, maximum: 50 },
          },
          additionalProperties: false,
        },
        result: {
          type: 'object',
          properties: {
            parts: {},
            totalCutLengthMm: {},
            utilizationPct: {},
            bedWidthMm: {},
            bedHeightMm: {},
          },
          additionalProperties: false,
        },
      },
      {
        id: 'export',
        class: 'read_only',
        summary: 'Exports unfolded laser-ready geometry as DXF or SVG.',
        params: {
          type: 'object',
          properties: {
            format: { enum: ['dxf', 'svg'] },
            bedWidthMm: { type: 'number', minimum: 100, maximum: 3000 },
            bedHeightMm: { type: 'number', minimum: 100, maximum: 3000 },
            marginMm: { type: 'number', minimum: 1, maximum: 50 },
            includeLabels: { type: 'boolean' },
          },
          additionalProperties: false,
        },
        result: {
          type: 'object',
          properties: {
            cancelled: {},
            saved: {},
            format_id: {},
            parts: {},
            refusal: {},
          },
          additionalProperties: false,
        },
      },
    ],
  },
} as const;

export const HEW_PLUGIN_MANIFEST_JSON = JSON.stringify(HEW_PLUGIN_MANIFEST, null, 2);
