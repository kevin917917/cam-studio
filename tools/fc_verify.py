"""用 FreeCAD 的精确 B-rep 验收 OCL 的 CL 点：球心到实体距离必须 >= R。

用法（先跑 tools/export_cl.cjs 生成 .tmp/clpoints.json）：
  "D:/Program Files/FreeCAD 0.21/bin/FreeCADCmd.exe" tools/fc_verify.py
判定：dist < R - 0.01 → 该点会切进零件（过切），穿透深度 = R - dist。
本脚本不走 FreeCAD 的 Waterline 工序——那条路内部也是调 OCL，同源不算对拍。
"""
import json
import FreeCAD, Part

STEP = r'C:\Users\kevin\Desktop\机加工\114095 XR铝盒.STEP'
CL = r'D:\hermes-output\CAM-Studio\.tmp\clpoints.json'
R = 3.0                      # 球刀 D6 半径
SAMPLE = 600                 # 抽取点数

shp = Part.Shape()
shp.read(STEP)
bb = shp.optimalBoundingBox()
print('实体体积 %.1f mm³  最优包围盒 X %.2f~%.2f Y %.2f~%.2f Z %.2f~%.2f'
      % (shp.Volume, bb.XMin, bb.XMax, bb.YMin, bb.YMax, bb.ZMin, bb.ZMax))

pts = json.load(open(CL, encoding='utf-8'))
step = max(1, len(pts) // SAMPLE)
groups = {}
for it in pts[::step]:
    x, y, z = it['p']
    d = shp.distToShape(Part.Vertex(x, y, z + R))[0]
    groups.setdefault(it['kind'], []).append(d)

for kind, ds in groups.items():
    gouge = [R - d for d in ds if d < R - 0.01]
    print('%-9s %4d 点  距离 min %.3f / max %.3f  过切 %d 点  最大穿透 %.2f mm  平均 %.2f mm'
          % (kind, len(ds), min(ds), max(ds), len(gouge),
             max(gouge) if gouge else 0, sum(gouge) / len(gouge) if gouge else 0))
