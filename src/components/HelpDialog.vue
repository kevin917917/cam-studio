<script setup lang="ts">
import { computed, ref } from 'vue'
import { lang, t } from '../i18n'

defineEmits<{ (e: 'close'): void }>()

type Block =
  | { k: 'h'; v: string }
  | { k: 'p'; v: string }
  | { k: 'f'; v: string }
  | { k: 'pre'; v: string }
  | { k: 'warn'; v: string }
  | { k: 'ul'; v: string[] }
  | { k: 'ol'; v: string[] }

interface Sec { id: string; title: string; blocks: Block[] }

const zh: Sec[] = [
  { id: 'intro', title: '1 软件概览', blocks: [
    { k: 'p', v: 'CAM Studio 是一套面向三轴立式加工中心的 2.5D 计算机辅助制造工具。读入零件模型，自动计算毛坯、生成面铣与清料刀路、做毛坯去除仿真，最后输出 FANUC 参考 NC 程序。' },
    { k: 'h', v: '它能做什么' },
    { k: 'ul', v: [
      '模型读取、包围盒、平面/圆柱面统计',
      '毛坯自动生成（包围盒 + 侧面余量 + 顶面余量），原点显式可查',
      '面铣（Zig-Zag 栅格）与 2.5D 清料（毛坯减零件，自动绕岛）',
      'Z 高度场毛坯仿真，实时看材料被切掉的过程',
      'FANUC 参考 NC 输出（含程序头注释与安全警告）'
    ]},
    { k: 'h', v: '它不能做什么' },
    { k: 'ul', v: [
      '不做五轴、不做车削、不做自由曲面精加工',
      '不做刀具/刀柄碰撞检测，夹具只存参数不参与判定',
      '不做半径补偿（外轮廓需控制器 G41/G42）',
      '输出为参考 NC，不是可直接上机的生产程序'
    ]}
  ]},
  { id: 'layout', title: '2 界面布局', blocks: [
    { k: 'p', v: '窗口分四区，和主流 CAM 一致：' },
    { k: 'ul', v: [
      '特征树（左）：项目 / 3D 模型 / 毛坯 / 夹具 / 刀具 / 工序 / G 代码，点击跳到对应向导步骤',
      '视口（中）：3D 显示零件、毛坯线框（黄色）、刀路（绿色切削 / 黄色连接 / 灰色空移）',
      '向导面板（右）：六步向导，按顺序走完就是一套完整程序',
      '控制台（底）：G代码看程序，日志看每一步的计算结果与耗时'
    ]},
    { k: 'p', v: '视口操作：左键拖动旋转、滚轮缩放、右键拖动平移。' },
    { k: 'p', v: '快捷键：F1 打开本手册，Esc 关闭。右上角 EN / 中文 按钮切换界面语言，设置会被记住。' }
  ]},
  { id: 'wizard', title: '3 六步向导操作', blocks: [
    { k: 'h', v: '第 1 步 · 模型与特征' },
    { k: 'p', v: '点工具条「载入 STEP 模型」。软件会显示：包围盒尺寸、面数、三角面数、体积、腔底 Z、圆柱半径列表。' },
    { k: 'ul', v: [
      '包围盒：模型的最小轴对齐盒子，是毛坯计算的输入',
      '腔底 Z：低于顶面且面积最大的 +Z 平面，型腔/槽的深度基准',
      '圆柱半径：用于判断模型里有没有真正的圆孔（区别于槽端圆角）'
    ]},
    { k: 'h', v: '第 2 步 · 装夹与毛坯' },
    { k: 'ul', v: [
      '毛坯余量：四周各留多少，默认 5 mm。改了之后点「应用毛坯设置」重算',
      '顶面余量：顶面要铣掉多少，默认 2 mm，决定面铣分几层',
      '原点 X/Y/Z：毛坯最小角相对模型原点的偏移，只读显示。G 代码的坐标以它为准',
      '夹具：类型/总高/安全避让/夹持范围，用于记录工艺信息'
    ]},
    { k: 'warn', v: '注意：本版本夹具不参与干涉判定，刀路不会因为夹持范围自动避让。' },
    { k: 'h', v: '第 3 步 · 刀具' },
    { k: 'ul', v: [
      '直径 D：决定行距上限和能否进入窄槽。默认 D6 平底刀',
      '转速 S / 进给 F：直接写进 G 代码（S… M03 / F…）',
      '下刀进给：垂直下刀用，一般取切削进给的 1/5～1/3'
    ]},
    { k: 'h', v: '第 4 步 · 加工工序' },
    { k: 'ul', v: [
      '步距：相邻两条刀路的间距（mm）。越小表面越好、时间越长',
      '每层切深：一次下刀切多深，决定分层数',
      '行刀角度：0° 沿 X 方向走；45° 常用于改善表面纹路',
      '安全平面 Z：抬刀高度，必须高于毛坯顶面',
      '按钮「生成面铣刀路」只切顶面余量；「2.5D 清料」按毛坯减零件逐层清掉全部余料'
    ]},
    { k: 'h', v: '第 5 步 · 验证与仿真' },
    { k: 'p', v: '点「开始毛坯仿真」，视口切换成被铣过的毛坯。仿真只做材料去除，不校验碰撞。' },
    { k: 'h', v: '第 6 步 · 输出' },
    { k: 'p', v: '点「生成 G 代码」，底部控制台切到 G代码 页即可查看；点「导出 .nc 文件…」保存到任意路径。' }
  ]},
  { id: 'algo', title: '4 刀路算法与公式', blocks: [
    { k: 'p', v: '每一步的计算链条都可追溯，不出现黑箱结果。' },
    { k: 'h', v: '4.1 包围盒与毛坯' },
    { k: 'f', v: 'Lx = Xmax − Xmin + 2×余量' },
    { k: 'f', v: 'Ly = Ymax − Ymin + 2×余量' },
    { k: 'f', v: 'Lz = Zmax − Zmin + 顶面余量' },
    { k: 'f', v: '原点 = (Xmin − 余量, Ymin − 余量, Zmin)' },
    { k: 'p', v: '刀路坐标全部以毛坯原点为参考，和 G 代码里的 X/Y/Z 一一对应。' },
    { k: 'h', v: '4.2 切片（截面轮廓）' },
    { k: 'p', v: '对每个三角面判断是否跨过 Z=z 平面，跨过则求交得一条线段；所有线段按端点坐标哈希串成闭环。环的面积用鞋带公式：' },
    { k: 'f', v: 'A = ½ Σ (xᵢ·yᵢ₊₁ − xᵢ₊₁·yᵢ)' },
    { k: 'h', v: '4.3 绕岛（扫描线 + 奇偶规则）' },
    { k: 'p', v: '每条扫描线 y = y₀ + k·步距 与所有环求交，交点按 x 排序后两两配对，配对区间就是这一次要切的材料。内环（岛、腔、孔）因为贡献偶数个交点，被自动跳过——不需要多边形偏置，也不会出现偏置自交。' },
    { k: 'f', v: '切削区间 = [x₂ᵢ + r, x₂ᵢ₊₁ − r]，r = 刀具半径' },
    { k: 'h', v: '4.4 分层' },
    { k: 'f', v: '层数 N = ⌈(Z顶 − Z底) ÷ 每层切深⌉' },
    { k: 'f', v: '第 k 层 Z = Z顶 − k × 每层切深（不低于 Z底）' },
    { k: 'h', v: '4.5 清料区' },
    { k: 'f', v: '待去除区 = 毛坯矩形 ⊖ 零件该层截面' },
    { k: 'p', v: '把「毛坯矩形 + 零件该层所有轮廓」一起送进同一条奇偶规则，一次得到真实余料带。这就是毛坯减零件，不用单独的布尔求差。' },
    { k: 'h', v: '4.6 覆盖率与工时' },
    { k: 'f', v: '覆盖率 = 实际切削面积 ÷ 待去除面积' },
    { k: 'f', v: '工时 ≈ 切削总长 ÷ 进给 F' }
  ]},
  { id: 'sim', title: '5 毛坯仿真', blocks: [
    { k: 'p', v: '采用 Z 高度场（扫描线 Z-buffer）：把毛坯范围切成 190 列的网格，每格只存一个高度值。刀具（平底刀 = 圆柱）走过的位置，把格点高度降到刀底 Z。' },
    { k: 'p', v: '相比三角网格布尔差，高度场每个采样点只存一个浮点数，速度快一个量级，也天然不会有自交/破面。代价是不能表示倒扣与侧向切削——三轴 2.5D 加工里不会遇到。' },
    { k: 'p', v: '看仿真时建议把工具条的「刀路」勾去掉，否则绿色刀路线会盖住被铣表面。' }
  ]},
  { id: 'nc', title: '6 G 代码导出与上机', blocks: [
    { k: 'h', v: '程序结构' },
    { k: 'pre', v: '%\nO0001\n(程序: 零件名_face_pocket)\n(毛坯: 139.0x82.0x43.0mm)\n(机床: FANUC 0i-MF)\n(注意: 参考 NC，上机前必须空运行并逐行核对)\nN10 G17 G21 G40 G49 G80 G90\nG0 Z63.000\nS6000 M03\nG54\nG1 X… Y… Z41.000 F200\nG1 X… Y… F1200\n…\nM05\nG91 G28 Z0.\nG90\nM30\n%' },
    { k: 'h', v: '导出方式（三种）' },
    { k: 'ol', v: [
      '工具条「生成 G 代码」：生成后在底部控制台查看全文',
      '输出页「导出 .nc 文件…」：弹出保存对话框'
    ]},
    { k: 'h', v: '上机前三件事（必须做）' },
    { k: 'ol', v: [
      '空运行：单段 + 降低快速倍率，确认没有撞夹具/超程',
      '核对坐标系：G54 的零点是否与毛坯原点一致',
      '核对刀具：本程序不含 T/M6/G43，刀具长度补偿必须人工装夹确认'
    ]},
    { k: 'warn', v: '参考 NC 不含控制器字典，不保证与你的机床完全匹配。首次使用请先在废料上试切。' }
  ]},
  { id: 'part', title: '7 更换零件', blocks: [
    { k: 'p', v: 'STEP 解析依赖 OpenCASCADE，在软件外离线完成一次：' },
    { k: 'pre', v: 'python tools/step2json.py "D:/零件/xxx.STEP" "public/data/xxx.json"' },
    { k: 'p', v: '然后在软件里点「载入 STEP 模型」，选择那个 .json 文件即可直接载入。' },
    { k: 'p', v: '输出 JSON 里包含：包围盒、体积、平面/圆柱统计、+Z 平面清单（带 Z 值）、三角网格。' }
  ]},
  { id: 'faq', title: '8 常见问题', blocks: [
    { k: 'h', v: 'Q：生成的刀路是空的？' },
    { k: 'p', v: '先看日志。多数是步距大于窄槽宽度（刀进不去），或清料深度设置到了零件以下。' },
    { k: 'h', v: 'Q：仿真表面有条纹？' },
    { k: 'p', v: '高度场分辨率限制，属正常。调大网格列数可减轻，但会变慢。' },
    { k: 'h', v: 'Q：刀路从毛坯外面开始？' },
    { k: 'p', v: '面铣按毛坯矩形外扩了刀具半径，属正常。若不希望切到夹具区域，请缩小毛坯或改刀具直径。' },
    { k: 'h', v: 'Q：数据存在哪？' },
    { k: 'p', v: '在 %LOCALAPPDATA%\\CAMStudio，整个目录拷贝即可迁移。' },
    { k: 'h', v: 'Q：怎么彻底卸载？' },
    { k: 'p', v: '删除 exe 和 %LOCALAPPDATA%\\CAMStudio 目录即可，不写系统其它位置。' },
    { k: 'h', v: '技术支持' },
    { k: 'p', v: '提供机器码与截图，可快速定位问题。' }
  ]}
]

const en: Sec[] = [
  { id: 'intro', title: '1 Overview', blocks: [
    { k: 'p', v: 'CAM Studio is a 2.5D CAM tool for 3-axis vertical machining centres. It reads a part model, builds the stock, generates face-milling and clearing toolpaths, simulates material removal, and outputs a FANUC reference NC program.' },
    { k: 'h', v: 'What it does' },
    { k: 'ul', v: [
      'Model import, bounding box, planar/cylindrical face statistics',
      'Automatic stock from the bbox (side + top allowance), explicit origin',
      'Face milling (zig-zag raster) and 2.5D clearing (stock minus part, island-aware)',
      'Z height-field stock simulation',
      'FANUC reference NC output with header comments and safety warnings'
    ]},
    { k: 'h', v: 'What it does not do' },
    { k: 'ul', v: [
      'No 5-axis, no turning, no free-form finishing',
      'No tool/holder collision checking; the fixture is data only',
      'No cutter compensation — use G41/G42 on the controller',
      'The output is reference NC, not a production program'
    ]}
  ]},
  { id: 'layout', title: '2 Layout', blocks: [
    { k: 'p', v: 'Four areas, like mainstream CAM:' },
    { k: 'ul', v: [
      'Feature tree (left): job / model / stock / fixture / tool / operations / G-code; click to jump',
      'Viewport (middle): part, stock wireframe (yellow), toolpath (green cut / yellow link / grey rapid)',
      'Wizard (right): six steps; finish them in order and the program is complete',
      'Console (bottom): G-code view and the computation log'
    ]},
    { k: 'p', v: 'Viewport: drag with the left button to orbit, wheel to zoom, right button to pan.' },
    { k: 'p', v: 'Shortcuts: F1 opens this manual, Esc closes it. The EN / 中文 button at the top right switches the UI language and remembers it.' }
  ]},
  { id: 'wizard', title: '3 Six-step wizard', blocks: [
    { k: 'h', v: 'Step 1 · Model & features' },
    { k: 'p', v: 'Click "Load STEP model". The panel shows bbox size, face count, triangle count, volume, pocket floor Z and the cylinder radius list.' },
    { k: 'ul', v: [
      'Bounding box: axis-aligned minimum box — the input for the stock',
      'Pocket floor Z: the largest +Z plane below the top — the depth reference',
      'Cylinder radii: tells real round holes apart from slot end radii'
    ]},
    { k: 'h', v: 'Step 2 · Setup & stock' },
    { k: 'ul', v: [
      'Side allowance: material around the part (default 5 mm). Click "Apply stock" after changing',
      'Top allowance: how much to face off the top (default 2 mm) — sets the number of face-milling levels',
      'Origin X/Y/Z: offset of the stock min corner from the model origin (read-only); all NC coordinates refer to it',
      'Fixture: type / height / keep-out / clamp range — process information'
    ]},
    { k: 'warn', v: 'Note: the fixture does not participate in interference checking in this version.' },
    { k: 'h', v: 'Step 3 · Tool' },
    { k: 'ul', v: [
      'Diameter D: limits the stepover and decides whether a narrow slot is reachable (default D6 flat)',
      'Spindle S / feed F: written straight into the NC (S… M03 / F…)',
      'Plunge feed: use 1/5–1/3 of the cutting feed'
    ]},
    { k: 'h', v: 'Step 4 · Operations' },
    { k: 'ul', v: [
      'Stepover: distance between passes — smaller means better surface and longer time',
      'Stepdown: depth per level, sets the layer count',
      'Raster angle: 0° along X; 45° often improves the surface pattern',
      'Safe plane Z: retract height, must be above the stock top',
      '"Face toolpath" removes the top allowance; "2.5D clear" removes everything above the part, layer by layer'
    ]},
    { k: 'h', v: 'Step 5 · Verify & simulate' },
    { k: 'p', v: 'Click "Run stock simulation"; the viewport shows the machined stock. Material removal only — no collision checks.' },
    { k: 'h', v: 'Step 6 · Output' },
    { k: 'p', v: 'Click "Generate G-code" and switch the console to the G-code tab; click "Export .nc file…" to save anywhere.' }
  ]},
  { id: 'algo', title: '4 Algorithms and formulas', blocks: [
    { k: 'p', v: 'Every step is traceable — no black boxes.' },
    { k: 'h', v: '4.1 Bounding box and stock' },
    { k: 'f', v: 'Lx = Xmax − Xmin + 2×allowance' },
    { k: 'f', v: 'Ly = Ymax − Ymin + 2×allowance' },
    { k: 'f', v: 'Lz = Zmax − Zmin + top allowance' },
    { k: 'f', v: 'origin = (Xmin − allowance, Ymin − allowance, Zmin)' },
    { k: 'p', v: 'All toolpath coordinates are relative to the stock origin, matching X/Y/Z in the NC.' },
    { k: 'h', v: '4.2 Slicing' },
    { k: 'p', v: 'Every triangle crossing Z=z yields a segment; segments are chained into closed loops by hashing endpoints. Loop area uses the shoelace formula:' },
    { k: 'f', v: 'A = ½ Σ (xᵢ·yᵢ₊₁ − xᵢ₊₁·yᵢ)' },
    { k: 'h', v: '4.3 Island avoidance (scanline + even-odd)' },
    { k: 'p', v: 'Each scanline is intersected with all loops; sorted crossings are paired, and each pair is a cut interval. Inner loops (islands, cavities, holes) contribute an even number of crossings and are skipped automatically — no polygon offsetting and no self-intersections.' },
    { k: 'f', v: 'cut interval = [x₂ᵢ + r, x₂ᵢ₊₁ − r], r = tool radius' },
    { k: 'h', v: '4.4 Layering' },
    { k: 'f', v: 'N = ⌈(Ztop − Zbottom) ÷ stepdown⌉' },
    { k: 'f', v: 'Z(k) = Ztop − k × stepdown (not below Zbottom)' },
    { k: 'h', v: '4.5 Clearing region' },
    { k: 'f', v: 'removal = stock rectangle ⊖ part section at this Z' },
    { k: 'p', v: 'The stock rectangle plus the part loops go through the same even-odd rule, giving the real remaining band — stock minus part without a boolean difference.' },
    { k: 'h', v: '4.6 Coverage and time' },
    { k: 'f', v: 'coverage = cut area ÷ removal area' },
    { k: 'f', v: 'time ≈ total cut length ÷ feed F' }
  ]},
  { id: 'sim', title: '5 Stock simulation', blocks: [
    { k: 'p', v: 'Z height field (scanline Z-buffer): the stock is rasterised into a 190-column grid with one height per cell. Where the tool (a cylinder for a flat mill) passes, cell heights drop to the tool bottom.' },
    { k: 'p', v: 'Compared with triangle-mesh booleans, a height field stores one float per sample: an order of magnitude faster and immune to self-intersections. It cannot represent undercuts or side cutting — irrelevant for 3-axis 2.5D work.' },
    { k: 'p', v: 'Uncheck "Paths" in the toolbar while simulating, otherwise the green toolpath hides the milled surface.' }
  ]},
  { id: 'nc', title: '6 Exporting NC', blocks: [
    { k: 'h', v: 'Program structure' },
    { k: 'pre', v: '%\nO0001\n(program: part_face_pocket)\n(stock: 139.0x82.0x43.0mm)\n(machine: FANUC 0i-MF)\n(NOTE: reference NC - air-run before machining)\nN10 G17 G21 G40 G49 G80 G90\nG0 Z63.000\nS6000 M03\nG54\nG1 X… Y… Z41.000 F200\nG1 X… Y… F1200\n…\nM05\nG91 G28 Z0.\nG90\nM30\n%' },
    { k: 'h', v: 'Three ways to export' },
    { k: 'ol', v: [
      'Toolbar "Generate G-code": the program appears in the console',
      'Output step "Export .nc file…": opens the save dialog'
    ]},
    { k: 'h', v: 'Before cutting' },
    { k: 'ol', v: [
      'Air-run: single block, reduced rapid, no fixture or over-travel surprises',
      'Check the work offset: G54 zero must match the stock origin',
      'Check the tool: this program has no T/M6/G43 — set the length offset manually'
    ]},
    { k: 'warn', v: 'Reference NC carries no controller dictionary and may not match your machine. Cut air or scrap first.' }
  ]},
  { id: 'part', title: '7 Changing parts', blocks: [
    { k: 'p', v: 'STEP parsing uses OpenCASCADE and runs once, offline:' },
    { k: 'pre', v: 'python tools/step2json.py "D:/parts/xxx.STEP" "public/data/xxx.json"' },
    { k: 'p', v: 'Then click "Load STEP model" in the app and pick that .json file — JSON loads directly.' },
    { k: 'p', v: 'The JSON contains bbox, volume, plane/cylinder stats, the +Z plane list with Z values, and the triangle mesh.' }
  ]},
  { id: 'faq', title: '8 FAQ', blocks: [
    { k: 'h', v: 'Q: The toolpath is empty' },
    { k: 'p', v: 'Check the log first. Usually the stepover is wider than a narrow slot, or the clearing depth goes below the part.' },
    { k: 'h', v: 'Q: The simulated surface is stripy' },
    { k: 'p', v: 'Height-field resolution. Increase the grid columns to reduce it, at the cost of speed.' },
    { k: 'h', v: 'Q: The path starts outside the stock' },
    { k: 'p', v: 'Face milling extends beyond the stock rectangle by the tool radius. Shrink the stock or change the tool if that reaches the fixture.' },
    { k: 'h', v: 'Q: Where is my data?' },
    { k: 'p', v: 'In %LOCALAPPDATA%\\CAMStudio — copy the folder to migrate.' },
    { k: 'h', v: 'Q: How do I uninstall?' },
    { k: 'p', v: 'Delete the exe and %LOCALAPPDATA%\\CAMStudio. Nothing else is written to the system.' },
    { k: 'h', v: 'Support' },
    { k: 'p', v: 'Send the machine code and a screenshot and we can pinpoint the issue.' }
  ]}
]

const docs = computed(() => (lang.value === 'en' ? en : zh))
const sec = ref('intro')
const cur = computed(() => docs.value.find((s) => s.id === sec.value) || docs.value[0])
</script>

<template>
  <div class="wrap" @click.self="$emit('close')">
    <div class="dlg">
      <div class="top">
        <b>{{ lang === 'en' ? 'User manual · CAM Studio' : '用户手册 · CAM Studio' }}</b>
        <span class="ver">V1.0</span>
        <span class="sp"></span>
        <button class="x" @click="$emit('close')">{{ lang === 'en' ? 'Close (Esc)' : '关闭 (Esc)' }}</button>
      </div>
      <div class="body">
        <nav>
          <div v-for="n in docs" :key="n.id" class="ni" :class="{ on: sec === n.id }" @click="sec = n.id">{{ n.title }}</div>
        </nav>
        <article>
          <h2>{{ cur.title }}</h2>
          <template v-for="(b, i) in cur.blocks" :key="i">
            <h3 v-if="b.k === 'h'">{{ b.v }}</h3>
            <p v-else-if="b.k === 'p'">{{ b.v }}</p>
            <p v-else-if="b.k === 'f'" class="f">{{ b.v }}</p>
            <pre v-else-if="b.k === 'pre'">{{ b.v }}</pre>
            <p v-else-if="b.k === 'warn'" class="warn">{{ b.v }}</p>
            <ul v-else-if="b.k === 'ul'"><li v-for="(x, j) in b.v" :key="j">{{ x }}</li></ul>
            <ol v-else-if="b.k === 'ol'"><li v-for="(x, j) in b.v" :key="j">{{ x }}</li></ol>
          </template>
        </article>
      </div>
    </div>
  </div>
</template>

<style scoped>
.wrap { position: fixed; inset: 0; z-index: 8000; background: rgba(23, 33, 46, .28); display: grid; place-items: center; }
.dlg { width: min(1080px, 94vw); height: min(760px, 88vh); background: #fff; border: 1px solid #dde3ea; border-radius: 10px; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 24px 60px rgba(20, 33, 50, .18); }
.top { display: flex; align-items: center; gap: 10px; padding: 12px 16px; border-bottom: 1px solid #e8edf3; }
.top b { font-size: 14.5px; color: #0b4ea2; }
.ver { font-size: 11.5px; color: #7a8794; }
.sp { flex: 1; }
.x { background: #fff; color: #1d232b; border: 1px solid #cdd5df; border-radius: 5px; padding: 5px 10px; cursor: pointer; font-size: 12px; }
.x:hover { background: #f2f6fd; }
.body { flex: 1; display: grid; grid-template-columns: 200px 1fr; min-height: 0; }
nav { border-right: 1px solid #eef1f5; padding: 10px 0; overflow: auto; }
.ni { padding: 8px 16px; font-size: 12.5px; color: #6b7785; cursor: pointer; }
.ni:hover { background: #f5f8fc; }
.ni.on { background: #e3eefc; color: #0b4ea2; border-left: 2px solid #1677ff; font-weight: 600; }
article { overflow: auto; padding: 16px 22px 28px; }
h2 { font-size: 15px; color: #0b4ea2; margin: 4px 0 10px; }
h3 { font-size: 13px; color: #1f883d; margin: 16px 0 7px; }
p { font-size: 12.8px; line-height: 1.85; color: #3c4856; margin: 6px 0; }
ul, ol { margin: 6px 0 6px 18px; padding: 0; }
li { font-size: 12.8px; line-height: 1.8; color: #3c4856; }
pre { background: #f6f8fb; border: 1px solid #e5eaf0; border-radius: 6px; padding: 10px 12px; font: 12px/1.6 Consolas, monospace; color: #1a7f37; overflow: auto; }
.f { background: #f2f7fe; border-left: 3px solid #1677ff; padding: 6px 10px; font: 12.5px/1.6 "Cascadia Mono", Consolas, monospace; color: #0b4ea2; }
.warn { background: #fff8e6; border: 1px solid #f0d9a8; border-radius: 5px; padding: 8px 10px; color: #8a5a00; }
</style>
