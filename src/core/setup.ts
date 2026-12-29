/**
 * 多装夹（翻面）：把零件绕 X / Y 轴转一个角度，当成"第二次装夹"重新跑 +Z 流程，
 * 跑完再反向变换回原始坐标，输出第二段程序。
 *
 * 为什么这样算是对的：机床始终从 +Z 下刀，翻面是把零件转过来让另一面朝上，
 * 所以"转零件 + 正常三轴"和"转机床主轴"在几何上等价，且不需要五轴后处理。
 *
 * 约定：rotatePart 用正向旋转；生成的刀路要用 inverse 变回原始坐标。
 * 自检见 tools/fliptest.ts：旋转两次 90° = 180°，旋回原点是恒等。
 */
import type { PartData, Segment } from './types'

export type Axis = 'X' | 'Y'

const D2R = Math.PI / 180

/** 点绕 X 轴旋转（右手） */
export function rotX(p: [number, number, number], deg: number): [number, number, number] {
  const c = Math.cos(deg * D2R), s = Math.sin(deg * D2R)
  return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c]
}

/** 点绕 Y 轴旋转（右手） */
export function rotY(p: [number, number, number], deg: number): [number, number, number] {
  const c = Math.cos(deg * D2R), s = Math.sin(deg * D2R)
  return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c]
}

export function rotPoint(p: [number, number, number], axis: Axis, deg: number): [number, number, number] {
  return axis === 'X' ? rotX(p, deg) : rotY(p, deg)
}

/** 旋转整个零件（网格 + 包围盒）。面统计/平面清单在旋转后不再准确，仅供余量参考 */
export function rotatePart(part: PartData, axis: Axis, deg: number): PartData {
  const pos: number[] = []
  const mn = [Infinity, Infinity, Infinity]
  const mx = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < part.mesh.pos.length; i += 3) {
    const q = rotPoint([part.mesh.pos[i], part.mesh.pos[i + 1], part.mesh.pos[i + 2]], axis, deg)
    pos.push(q[0], q[1], q[2])
    for (let k = 0; k < 3; k++) { if (q[k] < mn[k]) mn[k] = q[k]; if (q[k] > mx[k]) mx[k] = q[k] }
  }
  return {
    ...part,
    name: `${part.name} @${axis}${deg}°`,
    aabb: { min: mn.map((v) => +v.toFixed(3)), max: mx.map((v) => +v.toFixed(3)) },
    mesh: { pos, idx: part.mesh.idx }
  }
}

/** 刀路反变换：把"翻转坐标系"下的刀路转回原始坐标 */
export function untransformSegments(segs: Segment[], axis: Axis, deg: number): Segment[] {
  const f = (x: number, y: number, z: number) => rotPoint([x, y, z], axis, -deg)
  return segs.map((s) => {
    const a = f(s.x1, s.y1, s.z1)
    const b = f(s.x2, s.y2, s.z2)
    return { ...s, x1: a[0], y1: a[1], z1: a[2], x2: b[0], y2: b[1], z2: b[2] }
  })
}

/** 翻面装夹的候选姿态：让四个侧面依次朝上 */
export const FLIP_POSES: { label: string; axis: Axis; deg: number }[] = [
  { label: '+X 面朝上', axis: 'Y', deg: -90 },
  { label: '−X 面朝上', axis: 'Y', deg: 90 },
  { label: '+Y 面朝上', axis: 'X', deg: 90 },
  { label: '−Y 面朝上', axis: 'X', deg: -90 },
  { label: '底面朝上（翻 180°）', axis: 'X', deg: 180 }
]
