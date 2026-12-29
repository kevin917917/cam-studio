import { ref } from 'vue'

export type Lang = 'zh' | 'en'

const KEY = 'camstudio.lang'

export const lang = ref<Lang>(((localStorage.getItem(KEY) as Lang) || 'zh'))

export function setLang(l: Lang) {
  lang.value = l
  localStorage.setItem(KEY, l)
}
export function toggleLang() {
  setLang(lang.value === 'zh' ? 'en' : 'zh')
}

/** 中文原文 → 英文；未收录的直接原样返回 */
const EN: Record<string, string> = {
  // —— 菜单 ——
  '文件(F)': 'File',
  '项目(P)': 'Project',
  '仿真(S)': 'Simulate',
  '视图(V)': 'View',
  '帮助(H)': 'Help',
  '载入零件…': 'Open part…',
  '导出 G 代码 (.nc)…': 'Export G-code (.nc)…',
  '清空工序与代码': 'Clear operations & code',
  '按包围盒重算毛坯': 'Rebuild stock from bbox',
  '查看模型信息': 'Model info',
  '查看工序列表': 'Operation list',
  '开始毛坯仿真': 'Run stock simulation',
  '停止/隐藏仿真': 'Stop / hide simulation',
  '显示 / 隐藏刀路': 'Toggle toolpath',
  '显示 / 隐藏仿真': 'Toggle simulation',
  '用户手册 (F1)': 'User manual (F1)',

  // —— 工具条 ——
  '载入 STEP 模型': 'Load STEP model',
  '生成毛坯': 'Build stock',
  '生成面铣刀路': 'Face toolpath',
  '生成清料刀路': 'Clear toolpath',
  '开始仿真': 'Start simulation',
  '生成 G 代码': 'Generate G-code',
  '刀路': 'Paths',
  '仿真': 'Sim',
  '未载入': 'Not loaded',

  // —— 左树 ——
  '加工项目': 'Job',
  'CNC 项目': 'CNC job',
  '3D模型': '3D model',
  '毛坯': 'Stock',
  '夹具': 'Fixture',
  '刀具': 'Tool',
  '加工工序': 'Operations',
  'G代码': 'G-code',
  '(已生成)': '(ready)',
  '(未生成)': '(none)',

  // —— 向导 ——
  '模型与特征': 'Model & features',
  '装夹与毛坯': 'Setup & stock',
  '验证与仿真': 'Verify & simulate',
  '输出': 'Output',

  // 1 模型
  '零件名': 'Part name',
  '包围盒 X/Y/Z': 'Bounding box X/Y/Z',
  '面数 / 三角面': 'Faces / triangles',
  '平面 / 圆柱面': 'Planes / cylinders',
  '体积': 'Volume',
  '腔底 Z': 'Pocket floor Z',
  '圆柱半径': 'Cylinder radii',
  '顶面(+Z) 为加工基准面；Z 高度场按毛坯范围 190 列网格。':
    'Top (+Z) is the machining datum; the Z height field uses a 190-column grid over the stock.',

  // 2 毛坯
  '毛坯定义': 'Stock definition',
  '毛坯形状': 'Stock shape',
  '长度 X (mm)': 'Length X (mm)',
  '宽度 Y (mm)': 'Width Y (mm)',
  '高度 Z (mm)': 'Height Z (mm)',
  '原点 X / Y / Z': 'Origin X / Y / Z',
  '材料': 'Material',
  '铝合金6061': 'Aluminium 6061',
  '45钢': 'Steel 45',
  '毛坯余量 (mm)': 'Side allowance (mm)',
  '顶面余量 (mm)': 'Top allowance (mm)',
  '应用毛坯设置': 'Apply stock',
  '夹具类型': 'Fixture type',
  '平口钳(自动夹紧)': 'Vise (auto clamp)',
  '无夹具(自由状态)': 'No fixture (free)',
  '夹具总高 (mm)': 'Fixture height (mm)',
  '安全避让距离 (mm)': 'Keep-out distance (mm)',
  '支撑方向': 'Support side',
  '底面支撑(bottom)': 'Bottom support',
  '夹持 X 最小/最大': 'Clamp X min/max',
  '夹持 Y 最小/最大': 'Clamp Y min/max',
  '刀路与夹持盒 +{0}mm 的干涉判定在 MVP 中仅做提示，未做强干涉拦截。':
    'Interference with the clamp box +{0} mm is only reported in this version; no hard blocking.',

  // 3 刀具
  '刀具编号': 'Tool ID',
  '刀具名': 'Tool name',
  '直径 D (mm)': 'Diameter D (mm)',
  '刃数': 'Flutes',
  '最高转速 (rpm)': 'Max spindle (rpm)',
  '最大进给 (mm/min)': 'Max feed (mm/min)',
  '主轴转速 S': 'Spindle S',
  '切削进给 F': 'Cutting feed F',
  '下刀进给': 'Plunge feed',
  '机床：{0} · {1} · 行程 {2}/{3}/{4} · {5} · 主轴功率 {6} kW':
    'Machine: {0} · {1} · travel {2}/{3}/{4} · {5} · spindle {6} kW',

  // 4 工序
  '加工面': 'Machining face',
  '顶面(+Z) · Z={0}': 'Top (+Z) · Z={0}',
  '工序类型': 'Operation type',
  '面铣 / 型腔清料': 'Face mill / pocket clear',
  '步距 / 每层切深': 'Stepover / stepdown',
  '每层切深 (mm)': 'Stepdown (mm)',
  '行刀角度 (°)': 'Raster angle (°)',
  '精加工余量 (mm)': 'Finish allowance (mm)',
  '安全平面 Z': 'Safe plane Z',
  '2.5D 清料（毛坯−零件）': '2.5D clear (stock − part)',
  '{0} 层 / 岛 {1} / 覆盖率 {2}% / {3} mm': '{0} levels / {1} islands / {2}% covered / {3} mm',
  '还没有工序': 'No operations yet',

  // 5 仿真
  '仿真方式': 'Simulation method',
  'Z 高度场（扫描线 Z-buffer）': 'Z height field (scanline Z-buffer)',
  '网格': 'Grid',
  '190 列（自适应行数）': '190 columns (auto rows)',
  '刀路总长': 'Total path length',
  '预计切削时间': 'Estimated cutting time',
  '毛坯顶 / 腔底 Z': 'Stock top / floor Z',
  '开始毛坯仿真': 'Run stock simulation',
  '仿真只做材料去除，不做刀具/刀柄碰撞；上机前仍需空运行。':
    'Simulation removes material only — no tool or holder collision checks. Still air-run before cutting.',

  // 6 输出
  '程序名': 'Program name',
  '行数': 'Lines',
  '控制器': 'Controller',
  '导出 .nc 文件…': 'Export .nc file…',
  '参考 NC：不含 T/M6/G43，刀具与长度补偿须人工装夹确认；上机前必须单段空运行。':
    'Reference NC: no T/M6/G43. Tool and length offset must be set manually. Single-block air-run before machining.',

  // 控制台
  '日志': 'Log',
  '导出 .nc': 'Export .nc',
  '重新生成': 'Regenerate',
  '（尚未生成，点“生成 G 代码”）': '(not generated yet — click “Generate G-code”)',

  // STEP 提示
  '这个文件是 STEP，需要先转换': 'This is a STEP file — convert it first',
  '软件在浏览器内核里跑，读的是转换后的 JSON（STEP → OCC 解析 → JSON）。STEP 原件需要先离线转换一次：':
    'The app runs on a browser kernel and reads converted JSON (STEP → OCC → JSON). Convert the STEP once, offline:',
  '转换完，再点「载入 STEP 模型」选择那个 .json 文件即可（.json 可直接载入）。':
    'After that, click “Load STEP model” and pick the .json file — JSON loads directly.',
  '复制命令': 'Copy command',
  '知道了': 'Got it',

  // 日志
  '已复制转换命令，粘贴到命令行执行': 'Conversion command copied — paste it into a shell',
  '已清空工序与 G 代码': 'Operations and G-code cleared',
  '已载入 {0}：{1} 面 / {2} 三角面 / 体积 {3} mm³':
    'Loaded {0}: {1} faces / {2} triangles / volume {3} mm³',
  '毛坯已按包围盒生成：{0}×{1}×{2}，原点({3}, {4}, {5})':
    'Stock rebuilt from bbox: {0}×{1}×{2}, origin ({3}, {4}, {5})',
  '腔底识别：Z = {0}（+Z 平面，面积 {1} mm²）': 'Pocket floor: Z = {0} (+Z plane, area {1} mm²)',
  '未找到内部 +Z 平面，型腔深度取毛坯底': 'No internal +Z plane found — pocket depth uses stock bottom',
  '载入失败：{0}': 'Load failed: {0}',
  '所选文件是 STEP：需先用 tools/step2json.py 转成 JSON（弹窗里有命令）':
    'STEP selected: convert it with tools/step2json.py first (command shown in the dialog)',
  '已从文件载入：{0}': 'Loaded from file: {0}',
  '不是有效的零件 JSON：{0}': 'Not a valid part JSON: {0}',
  '面铣：{0} 层，{1} 段切削，长度 {2} mm，覆盖率 {3}%，耗时 {4} ms':
    'Face mill: {0} levels, {1} cuts, {2} mm long, {3}% covered, {4} ms',
  '清料：{0} 层 / 岛 {1} / 切削 {2} mm / 覆盖率 {3}% / 耗时 {4} ms':
    'Clearing: {0} levels / {1} islands / {2} mm cut / {3}% covered / {4} ms',
  '没有刀路，先生成工序': 'No toolpath yet — generate an operation first',
  '仿真完成：{0}×{1} 高度场，最低 Z={2}，耗时 {3} ms':
    'Simulation done: {0}×{1} height field, min Z={2}, {3} ms',
  '没有刀路可导出，请先生成面铣/清料刀路':
    'Nothing to export — generate a face or clearing toolpath first',
  '已生成参考 NC：{0} 行。上机前必须空运行核对。':
    'Reference NC generated: {0} lines. Air-run and check before machining.',
  'NC 已保存到：{0}': 'NC saved to: {0}',
  '已取消保存': 'Save cancelled',
  '载入模型…': 'Loading model…',
  '生成面铣刀路…': 'Generating face toolpath…',
  '生成清料刀路…': 'Generating clearing toolpath…',
  '毛坯仿真…': 'Simulating stock…',
  'CAM Studio 启动 · Vue3 + Three.js + Z 高度场仿真':
    'CAM Studio started · Vue3 + Three.js + Z height field',
  '内核为纯前端实现：截面切片 / 扫描线绕岛 / 分层 / 后处理，无外部 CAM 依赖':
    'Kernel is pure front-end: slicing / scanline island avoidance / layering / post — no external CAM dependency',
  '面铣 顶面(+Z) D{0}': 'Face mill top (+Z) D{0}',
  '2.5D清料 D{0}': '2.5D clear D{0}',
  '平底立铣刀 D6': 'Flat end mill D6',
  '3轴(立式加工中心)': '3-axis (vertical machining centre)',
  '粗毛坯(需表面处理)': 'Rough stock (needs facing)',

  // —— 半径补偿 / 刀柄碰撞 / 直接导入 ——
  '轮廓精修 D{0}': 'Profile finish D{0}',
  '刃长 (mm)': 'Flute length (mm)',
  '悬伸 (mm)': 'Stick-out (mm)',
  '刀柄直径 (mm)': 'Holder Ø (mm)',
  '半径补偿': 'Cutter comp',
  '几何偏置（刀心轨迹）': 'Geometric offset (centre path)',
  '机床 G41 补偿': 'Controller G41',
  '生成轮廓精修刀路': 'Profile toolpath',
  '生成轮廓精修刀路…': 'Generating profile toolpath…',
  '轮廓精修：{0} 层 / 偏置 {1} mm / 长度 {2} mm / 耗时 {3} ms':
    'Profile: {0} levels / offset {1} mm / {2} mm long / {3} ms',
  '刀柄干涉检测': 'Holder collision check',
  '运行刀柄碰撞检测': 'Run holder collision check',
  '刀柄干涉检测：采样 {0} 点 / 最小余量 {1} mm / 问题 {2} 项 / 耗时 {3} ms':
    'Holder check: {0} samples / min clearance {1} mm / {2} issues / {3} ms',
  '干涉 [{0}]：{1} 处，最深 Z={2}，位置 ({3}, {4})':
    'Collision [{0}]: {1} points, worst Z={2}, at ({3}, {4})',
  '无干涉：刀柄全程安全': 'No collision — holder clears the whole path',
  '忽略干涉并强制导出': 'Ignore collisions and export anyway',
  '存在刀柄干涉，已阻止导出（勾选“忽略干涉并强制导出”可放行）':
    'Holder collision detected — export blocked (tick “Ignore collisions…” to override)',
  '解析 {0}…': 'Parsing {0}…',
  '{0} 直接解析完成：{1} 面组 / {2} 三角面 / 耗时 {3} ms':
    '{0} parsed directly: {1} face groups / {2} triangles / {3} ms',
  '解析失败：{0}': 'Parse failed: {0}',
  '解析警告 {0} 条：{1}': 'Parse warnings ({0}): {1}',
  '腔底识别（网格推断）：Z = {0}': 'Pocket floor (mesh heuristic): Z = {0}',
  '载入模型 (STEP/IGES)': 'Load model (STEP/IGES)',
  '装配实体': 'Assembly solid',
  '已切换到实体：{0}': 'Switched to solid: {0}',
  '{0} 直接解析完成：{1} 个实体 / {2} 三角面 / 耗时 {3} ms':
    '{0} parsed: {1} solid(s) / {2} triangles / {3} ms',
  '装配体：共 {0} 个实体（{1}），已选中 {2}，可在第 1 步切换':
    'Assembly: {0} solids ({1}) — selected {2}; switch in step 1',

  // —— 材料库 ——
  '编辑…': 'Edit…',
  '材料库': 'Material library',
  '切削线速度 vc 与每齿进给 fz 用于反算转速/进给': 'vc and fz are used to derive spindle speed and feed',
  '材料名称': 'Material',
  '备注': 'Note',
  '新增材料': 'Add material',
  '恢复默认': 'Restore defaults',
  '保存并应用': 'Save & apply',
  '关闭': 'Close',
  '至少要保留一种材料': 'Keep at least one material',
  '当前选中的材料已删除，保存后将切到第一种': 'The selected material was deleted; saving switches to the first one',
  '已恢复默认材料，点保存生效': 'Defaults restored — click Save to apply',
  '材料名不能为空': 'Material name cannot be empty',
  '材料名重复：{0}': 'Duplicate material name: {0}',
  '切削线速度与每齿进给必须大于 0': 'vc and fz must be greater than 0',
  '按材料计算 S/F': 'Calc S/F from material',
  '当前材料不在材料库中，请先编辑材料': 'Current material is not in the library — edit it first',
  '按材料计算：{0}': 'From material: {0}',
  '转速被机床上限 {0} rpm 截断': 'Spindle clamped to machine limit {0} rpm',
  '进给被机床上限 {0} mm/min 截断': 'Feed clamped to machine limit {0} mm/min',
  '材料库已保存，共 {0} 种；当前材料 {1}': 'Material library saved ({0} entries); current: {1}',

  // —— 刀具库 / 冷却液联动 ——
  '刀具库': 'Tool library',
  '每把刀带自己的材质/涂层与 vc 系数，乘在材料基准 vc 上': 'Each tool carries its own substrate/coating and vc factor, multiplied onto the material vc',
  '材质/涂层': 'Substrate/coating',
  '冷却液': 'Coolant',
  '联动表': 'Matrix',
  '材料 × 冷却液 联动表': 'Material × coolant matrix',
  '材料 \\ 冷却液': 'Material \\ Coolant',
  '干切': 'Dry',
  '乳化液': 'Flood coolant',
  '切削油': 'Cutting oil',
  '压缩空气': 'Air blast',
  '刀具名': 'Tool',
  '刃数': 'Flutes',
  '刃长': 'Flute len',
  '悬伸': 'Stickout',
  '刀柄D': 'Holder D',
  'vc 系数': 'vc factor',
  '最高转速': 'Max rpm',
  '新增刀具': 'Add tool',
  '至少要保留一把刀具': 'Keep at least one tool',
  '当前刀具已删除，保存后将切到第一把': 'Current tool deleted; saving switches to the first one',
  '已恢复默认刀具，点保存生效': 'Default tools restored — click Save to apply',
  '刀具名不能为空': 'Tool name cannot be empty',
  '直径与 vc 系数必须大于 0': 'Diameter and vc factor must be greater than 0',
  'vc 系数参考：涂层硬质合金 1.1~1.2 · 无涂层硬质合金 1.0 · 高速钢 0.4~0.5':
    'vc factor reference: coated carbide 1.1–1.2 · uncoated carbide 1.0 · HSS 0.4–0.5',
  '点击任意格子即套用该组合（材料 + 冷却液 → 转速/进给）。转速同时受刀具最高转速与机床上限约束。':
    'Click any cell to apply that combination (material + coolant → rpm/feed). Speed is limited by both tool max rpm and machine limit.',
  '已限幅': 'clamped',
  '已切换刀具：{0}': 'Tool switched: {0}',
  '刀具库已保存，共 {0} 把；当前 {1}': 'Tool library saved ({0} tools); current: {1}',
  '按材料计算（{0} · {1}）：{2}': 'From material ({0} · {1}): {2}',
  '转速截断：刀具上限 {0} rpm / 机床上限 {1} rpm': 'Speed clamped: tool max {0} rpm / machine max {1} rpm',
  '进给截断：机床上限 {0} mm/min': 'Feed clamped: machine max {0} mm/min',

  // —— 功率校核 / 钻孔攻丝 ——
  '进给倍率 (%)': 'Feed override (%)',
  '切削功率': 'Cutting power',
  '扭矩': 'Torque',
  '· 已按功率反推进给': '· feed reduced to power limit',
  '钻孔/攻丝参数表': 'Drill/tap table',
  '钻孔 / 攻丝参数表': 'Drill / tap parameters',
  '钻头/丝锥直径 (mm)': 'Drill/tap diameter (mm)',
  '螺距 P (mm)': 'Pitch P (mm)',
  '攻丝 vc 取钻孔的 0.5 倍；F = n × 螺距（刚性攻丝必须一致）':
    'Tapping vc = 0.5 × drilling vc; F = n × pitch (rigid tapping requires it)',
  '钻孔 G81/G83': 'Drill G81/G83',
  '攻丝 G84': 'Tap G84',
  '材料': 'Material',
  '点单元格即套用该材料的转速与进给；G83 深孔请按每次 3×D 退刀自行加 Q 值。':
    'Click a cell to apply that material\'s rpm/feed; for G83 deep holes add Q = 3×D per peck.',
  'kc (N/mm²)': 'kc (N/mm²)',
  '钻孔 vc': 'Drill vc',
  '钻孔 f (mm/r)': 'Drill f (mm/r)',
  '功率校核：按可用功率 {0} kW 反推进给 {1} → {2} mm/min（扭矩 {3} N·m）':
    'Power check: feed {1} → {2} mm/min by {0} kW available (torque {3} N·m)',
  '功率校核：{0} kW / 可用 {1} kW（{2}%），扭矩 {3} N·m':
    'Power check: {0} kW / {1} kW available ({2}%), torque {3} N·m',
  '功率校核：ap {0} × ae {1} mm 需 {2} kW > 可用 {3} kW，进给 {4} → {5} mm/min':
    'Power check: ap {0} × ae {1} mm needs {2} kW > {3} kW available; feed {4} → {5} mm/min',
  '钻孔参数已套用（{0}）：n={1} rpm，F={2} mm/min（G81/G83）':
    'Drill parameters applied ({0}): n={1} rpm, F={2} mm/min (G81/G83)',
  '攻丝参数已套用（{0}）：n={1} rpm，F={2} mm/min（G84，F=n×螺距）':
    'Tap parameters applied ({0}): n={1} rpm, F={2} mm/min (G84, F=n×pitch)',

  // —— 加工时间 / 上机设置 ——
  '加工时间估算': 'Cycle time estimate',
  '工序': 'Operation',
  '切削': 'Cutting',
  '快速': 'Rapid',
  '小计': 'Subtotal',
  '快速移动': 'Rapid moves',
  '换刀 {0} 次': 'Tool changes: {0}',
  '装夹/复位': 'Clamp / reset',
  '单件工时': 'Time per part',
  '上机设置': 'Machine setup',
  '原点': 'Work origin',
  '毛坯角 · 顶面': 'Stock corner · top',
  '毛坯角 · 底面': 'Stock corner · bottom',
  '毛坯中心 · 顶面': 'Stock center · top',
  '毛坯中心 · 底面': 'Stock center · bottom',
  'X0Y0 = 毛坯左下角(前左)，Z0 = 毛坯上表面': 'X0Y0 = stock front-left corner, Z0 = stock top face',
  'X0Y0 = 毛坯左下角(前左)，Z0 = 毛坯底面': 'X0Y0 = stock front-left corner, Z0 = stock bottom face',
  'X0Y0 = 毛坯中心，Z0 = 毛坯上表面': 'X0Y0 = stock center, Z0 = stock top face',
  'X0Y0 = 毛坯中心，Z0 = 毛坯底面': 'X0Y0 = stock center, Z0 = stock bottom face',
  '刀长补偿': 'Tool length comp',
  '输出 T / M06 / G43 H（需刀库刀长表）': 'Emit T / M06 / G43 H (needs tool length table)',
  '输出 M08 / M09': 'Emit M08 / M09',
  '斜插下刀': 'Ramp entry',
  '钢件推荐，铝件可关': 'Recommended for steel; optional for aluminium',
  '快速速度 (mm/min)': 'Rapid rate (mm/min)',
  '换刀时间 (s)': 'Tool change (s)',
  '装夹时间 (min)': 'Clamping (min)',
  '已生成 NC：{0} 行，原点 {1}': 'NC generated: {0} lines, origin {1}',
  '单件估算工时：{0}（切削 {1} + 快速/换刀/装夹）': 'Estimated cycle time: {0} (cutting {1} + rapid/tool change/clamping)',
  '上机前：空运行抬 Z100 → 单段 1% 倍率 → 首件留 0.3 mm 余量。仿真只验证顶面材料去除，不验证侧壁过切。':
    'Before cutting: dry run with Z raised 100 → single block at 1% override → 0.3 mm stock left on the first part. Simulation validates top-face removal only, not side-wall gouging.',

  // —— 仿真动画 ——
  '开始仿真': 'Run simulation',
  '重新仿真': 'Restart simulation',
  '暂停': 'Pause',
  '继续': 'Resume',
  '暂停 / 继续': 'Pause / resume',
  '重播': 'Replay',
  '重置仿真': 'Reset simulation',
  '仿真进度': 'Progress',
  '段 {0}': 'segment {0}',
  '已完成': 'done',
  '动画速度 (mm/s)': 'Animation speed (mm/s)',
  '开始仿真：{0} 段刀路，动画速度 {1} mm/s': 'Simulating {0} path segments at {1} mm/s',
  '仿真节奏': 'Playback pacing',
  '真实 ×10（快 10 倍）': 'Real time ×10',
  '真实 ×30': 'Real time ×30',
  '真实 ×60（1 秒 = 1 分钟机床时间）': 'Real time ×60 (1 s = 1 min of machine time)',
  '真实 ×300': 'Real time ×300',
  '固定 1500 mm/s（示意）': 'Fixed 1500 mm/s (schematic)',
  '固定 3000 mm/s（示意）': 'Fixed 3000 mm/s (schematic)',
  '真实节奏按每段实际速度推进：切削走 F、下刀走下刀进给、空行程走快速速度。':
    'Real-time pacing uses each move\'s actual speed: cutting at F, plunging at plunge feed, rapids at rapid rate.',
  '真实节奏 ×{0}': 'real time ×{0}',
  '固定 {0} mm/s': 'fixed {0} mm/s',
  '开始仿真：{0} 段运动，{1}': 'Simulating {0} moves, {1}',
  '仿真完成：{0}×{1} 高度场，最低 Z={2}，全部 {3} 段已走完':
    'Simulation done: {0}×{1} height field, min Z={2}, all {3} segments completed',

  // —— 侧壁与过切 ——
  '仿真完成：{0}×{1} 高度场，最低 Z={2}，{3} 段走完；模型 {4} 三角面（含侧壁）':
    'Simulation done: {0}×{1} height field, min Z={2}, {3} moves; model has {4} triangles (walls included)',
  '过切警告：{0} 个格子 / {1} mm²，最大过切 {2} mm':
    'Gouge warning: {0} cells / {1} mm², max {2} mm below design',
  '过切检查：未发现低于设计面的区域（网格 {0}×{1}）':
    'Gouge check: no cell below the design surface (grid {0}×{1})',
  '无过切：所有格子不低于设计面': 'No gouge: no cell below the design surface',
  '过切 {0} 个格子 / {1} mm²，最大 {2} mm（红色区域）':
    'Gouge: {0} cells / {1} mm², max {2} mm (red area)',
  '无真过切：低于设计面的格子都是倒扣/侧槽': 'No real gouge: every cell below the design surface is an undercut/side groove',
  '倒扣未验证 {0} 格（黄色）': '{0} cells are undercuts (yellow, unverifiable in 2.5D)',
  '过切检查：未发现真过切（网格 {0}×{1}）': 'Gouge check: no real gouge (grid {0}×{1})',
  '另有 {0} 格属于倒扣/侧槽（柱内中空），2.5D 高度场无法验证，已标黄':
    '{0} further cells are undercuts/side grooves (hollow column) — 2.5D height field cannot verify them, marked yellow',
  '六面高度场重建：{0} 三角面，耗时 {1} ms': 'Six-view rebuild: {0} triangles in {1} ms',
  '六面高度场（参考）：侧面过切 {0}': 'Six-view (reference): side gouge {0}',
  '结果模型带竖直侧壁：相邻格子有高差就补一片墙面；红色 = 低于设计面。':
    'The result model has vertical walls filled in wherever neighbouring cells differ in height; red = below the design surface.'
}

/** 取当前语言文本；支持 {0}{1} 占位 */
export function t(zh: string, ...args: (string | number)[]): string {
  let s = lang.value === 'en' ? (EN[zh] ?? zh) : zh
  args.forEach((a, i) => { s = s.split('{' + i + '}').join(String(a)) })
  return s
}

/** 用于操作名等运行时拼接（保持与 UI 语言一致） */
export function opName(kind: 'face' | 'pocket' | 'profile' | 'parallel3d' | 'rough3d' | 'through', dia: number): string {
  if (kind === 'face') return t('面铣 顶面(+Z) D{0}', dia)
  if (kind === 'profile') return t('轮廓精修 D{0}', dia)
  if (kind === 'parallel3d') return t('3D 平行精加工 D{0}', dia)
  if (kind === 'rough3d') return t('3D 等高粗加工 D{0}', dia)
  if (kind === 'through') return t('外轮廓铣穿 D{0}', dia)
  return t('2.5D清料 D{0}', dia)
}
