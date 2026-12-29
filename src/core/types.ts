// ---------- 数据契约 ----------
export type Loop = number[][]   // [[x,y], ...] 闭合环（首尾不重复存储）

export interface PartData {
  name: string
  aabb: { min: number[]; max: number[] }
  volume: number
  stats: { faces: number; planes: number; cylinders: number; triangles: number; cones?: number; spheres?: number; others?: number }
  mesh: { pos: number[]; idx: number[] }
  planesTop: { area: number; n: number[]; z: number }[]
  cylRadii: number[]
}

export interface Stock {
  shape: 'box'
  lenX: number; lenY: number; lenZ: number      // 毛坯尺寸
  ox: number; oy: number; oz: number            // 原点（最小角相对模型原点）
  allowance: number                             // 侧面/底面余量
  topAllowance: number                          // 顶面余量（面铣要去掉的）
  material: string
  state: string
}

export interface Machine {
  control: string; config: string; wcs: string
  travelX: number; travelY: number; travelZ: number
  maxSpindle: number; maxFeed: number; power: number
}

export interface Fixture {
  type: string; height: number; safeDist: number; support: string
  xMin: number; xMax: number; yMin: number; yMax: number
}

export interface Tool {
  id: string; name: string; type: 'flat'; diameter: number; flutes: number
  length: number      // 刃长（刀柄底部相对刀尖的高度）
  stickout: number    // 悬伸总长
  holderDia: number   // 刀柄/夹头直径
}

export interface OpParams {
  faceZ: number         // 目标面 Z
  stepdown: number      // 每层切深
  stepover: number      // 行距 mm
  finishing: number     // 精加工余量
  angle: number         // 行刀角度
  safeZ: number         // 安全平面
  feed: number          // 切削进给
  plunge: number        // 下刀进给
  spindle: number
  comp: 'offset' | 'controller'   // 半径补偿：几何偏置(刀心轨迹) / 机床 G41 补偿
}

export interface Segment {
  x1: number; y1: number; z1: number
  x2: number; y2: number; z2: number
  kind: 'cut' | 'link' | 'rapid'
}

/** 后处理 / 上机设置 */
export type OriginMode = 'corner-top' | 'corner-bottom' | 'center-top' | 'center-bottom'

export interface PostOptions {
  origin: OriginMode      // 工件坐标系零点的位置
  toolComp: boolean       // 输出 T/M06 + G43 H（需要刀库刀长表）
  coolant: boolean        // 输出 M08/M09
  ramp: boolean          // 斜插下刀（替代垂直下刀）
  rapidRate: number       // 快速移动速度 mm/min（仅用于时间估算）
  toolChangeSec: number   // 每次换刀耗时 s
  clampSec: number        // 装夹/复位耗时 min
}

export interface OpResult {
  id: number
  type: 'face' | 'pocket' | 'profile' | 'drill' | 'parallel3d' | 'rough3d' | 'through'
  name: string
  dia: number
  toolId: string
  segments: Segment[]
  cutLength: number
  levels: number
  regions: number
  islands: number
  timeMin: number
  covered: number // 覆盖率 0..1
  untrusted?: number // 落在近垂直面附近、OCL 结果不可信的 CL 点数
}
