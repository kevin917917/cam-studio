# CAM Studio

面向三轴数控加工的 2.5D CAM 原型。**布局 = 左侧特征树 / 中间视口 / 右侧向导面板 / 底部 G 代码控制台**，
右侧面板是六步向导：模型与特征 → 装夹与毛坯 → 刀具 → 加工工序 → 验证与仿真 → 输出。

技术栈：Vue 3 + TypeScript + Three.js（纯前端内核，无外部 CAM 依赖）。
STEP 解析在原生侧用 OCP（pythonocc）离线转成 JSON。

## 跑起来

```bash
npm install
npm run dev          # http://localhost:5199
```

换零件（需要本机 python + OCP）：

```bash
python tools/step2json.py "D:/path/to/part.STEP" "public/data/part.json"
```

然后把 `src/App.vue` 里 `loadPart()` 的 `fetch('/data/xr_box.json')` 改成新文件名。

## 目录

| 路径 | 作用 |
|---|---|
| `tools/step2json.py` | STEP → JSON：AABB、体积、平面/圆柱统计、三角网格 |
| `src/core/types.ts` | 全部数据契约（Project/Stock/Machine/Fixture/Tool/Op/Segment） |
| `src/core/slice.ts` | 三角网格在 Z 处切片 → 闭合轮廓环，含嵌套深度/点在环内 |
| `src/core/toolpath.ts` | 扫描线栅格 + 奇偶规则绕岛；分层；`buildClearOp` = 毛坯截面 − 零件截面 |
| `src/core/sim.ts` | Z 高度场（扫描线 Z-buffer）毛坯仿真 |
| `src/core/gcode.ts` | FANUC 参考 NC 后处理 |
| `src/components/Viewport.vue` | Three.js 视口：零件、毛坯线框、刀路、仿真面 |

## 核心算法（三行说完）

1. **切片**：三角形与 Z 平面求交得线段，端点哈希串成闭环。和仿真共用同一套几何，不会两套数据打架。
2. **绕岛**：每条扫描线与所有环求交、按 x 排序、**奇偶配对**成切削区间。内环（岛/腔）自然被跳过，
   不需要 Clipper 之类偏置库，也不需要布尔运算。
3. **清料区域**：待去除 = 毛坯矩形 + 零件该层所有轮廓，一起丢进奇偶规则 → 一次得到真实余料带。
   这就是"毛坯减零件"，不需要单独的布尔求差。

## 已验证（真实零件 114095 XR铝盒.STEP）

| 项 | 实测值 |
|---|---|
| 零件 | 381 面 / 14,431 三角面 / 体积 77,880 mm³ / AABB 129×72×41 |
| 毛坯 | 139×82×43（侧面余量 5、顶面余量 2），原点 (−69.5, −41, 0) |
| 腔底识别 | Z = 2.00（面积 6788.45 mm² 的 +Z 平面） |
| 面铣 | 1 层，39 段，5187 mm，覆盖率 91.0%，1 ms |
| 2.5D 清料 | 21 层，岛 13，77,294 mm，覆盖率 58.3%，573 ms |
| 仿真 | 190×112 高度场，最低 Z = 1.00，33 ms |
| 后处理 | 2,212 行 FANUC 参考 NC |

## 已知限制（写清楚，别当没看见）

- **不做刀具/刀柄碰撞检测**，夹具只存参数不参与判定。
- **不做半径补偿**：外轮廓类刀路需由控制器 G41/G42 或后续偏置解决；本版只出中心轨线。
- **精加工余量字段只存值**，未实现"粗加工面 = 目标面向外偏置 0.30"的等距面运算。
- **后处理不含 T/M6/G43**，输出为参考 NC，上机前必须空运行。
- 型腔只支持"直壁 + 平底"，不含斜面/曲面精加工。

## 下一步（按优先级）

1. 多边形偏置（Clipper2 / BSL）→ 真正的回字形轮廓 + 精修余量
2. 刀具扫掠体 vs 夹持盒 + 安全距离的 SAT 干涉判定
3. 钻孔工序（圆孔识别：OCC 圆柱面 + 轴向聚类）

---

# 桌面版

## 打包（单文件 exe）

```bash
bash desktop/build.sh
# → release/CAMStudio.exe   约 1.2 MB
```

链路：`npm run build` → `dist/` 打成 `www.zip` → 算 SHA256 前 16 位写 `stamp.txt` →
`csc` 把 www.zip + stamp + 三个 WebView2 DLL 全部内嵌，产出单文件 exe。
首次运行解压到 `%LOCALAPPDATA%\CAMStudio`（www / bin / webview / license.dat）。

## 内置帮助

`帮助(H)` 菜单或 **F1** 打开用户手册，8 章：软件概览 / 界面布局 / 六步向导操作 /
刀路算法与公式 / 毛坯仿真 / G 代码导出与上机 / 更换零件 / 常见问题。

## 中英文切换
标题栏右侧的 **EN / 中文** 按钮切换界面语言，选择保存在 localStorage（`camstudio.lang`），下次启动沿用。
覆盖范围：菜单、工具条、特征树、六步向导、日志、STEP 提示、用户手册（8 章全文双语）。
日志是「写入时的语言」，切换语言后新的日志行用新语言，历史行保持原样。

