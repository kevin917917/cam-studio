import type { Machine, OpParams, OriginMode, PostOptions, Segment, Stock, Tool } from './types'

const f3 = (v: number) => (Math.abs(v) < 5e-4 ? 0 : v).toFixed(3)

/** 工件坐标系零点在模型坐标中的位置 */
export interface OriginShift { x0: number; y0: number; z0: number }

export function originShift(stock: Stock, mode: OriginMode): OriginShift {
  const corner = mode.startsWith('corner')
  const top = mode.endsWith('top')
  return {
    x0: corner ? stock.ox : stock.ox + stock.lenX / 2,
    y0: corner ? stock.oy : stock.oy + stock.lenY / 2,
    z0: top ? stock.oz + stock.lenZ : stock.oz
  }
}

export function originLabel(mode: OriginMode): string {
  const xy = mode.startsWith('corner') ? '毛坯左下角(前左)' : '毛坯中心'
  const z = mode.endsWith('top') ? '毛坯上表面' : '毛坯底面'
  return `X0Y0 = ${xy}，Z0 = ${z}`
}

/** 一条实际运动（已在工件坐标系下） */
export interface Move {
  kind: 'rapid' | 'cut'
  x1: number; y1: number; z1: number
  x2: number; y2: number; z2: number
  feed: number
}

/** 这一段的实际速度 mm/min（快速 = 快速速度，垂直下刀 = 下刀进给） */
export function moveRate(m: Move, params: OpParams, post: PostOptions): number {
  if (m.kind === 'rapid') return post.rapidRate > 0 ? post.rapidRate : 15000
  const plunge = Math.abs(m.x2 - m.x1) < 1e-4 && Math.abs(m.y2 - m.y1) < 1e-4 && m.z2 < m.z1
  return plunge ? (params.plunge > 0 ? params.plunge : params.feed) : m.feed
}

export function moveLen(m: Move): number {
  return Math.hypot(m.x2 - m.x1, m.y2 - m.y1, m.z2 - m.z1)
}

export interface PlanInput {
  stock: Stock
  machine: Machine
  tool: Tool
  params: OpParams
  segments: Segment[]
  post: PostOptions
}

/**
 * 把刀路展开成实际运动序列（含抬刀、快速定位、下刀/斜插）。
 * 后处理与时间估算共用这一份，保证「导出的程序」与「算出来的时间」是同一件事。
 */
export function planMoves(input: PlanInput, applyShift = true): Move[] {
  const { stock, params: p, segments, post } = input
  const s = applyShift ? originShift(stock, post.origin) : { x0: 0, y0: 0, z0: 0 }
  const safe = +(p.safeZ - s.z0).toFixed(3)
  const mv: Move[] = []
  let cx: number | null = null
  let cy: number | null = null
  let cz: number | null = null

  const push = (kind: 'rapid' | 'cut', x1: number, y1: number, z1: number,
                x2: number, y2: number, z2: number, feed: number) => {
    mv.push({ kind, x1, y1, z1, x2, y2, z2, feed })
  }
  const rapidZ = (z: number) => { if (cz === null || Math.abs(z - cz) > 1e-4) { push('rapid', cx ?? 0, cy ?? 0, cz ?? safe, cx ?? 0, cy ?? 0, z, 0); cz = z } }
  const rapidXY = (x: number, y: number) => { push('rapid', cx ?? x, cy ?? y, cz ?? safe, x, y, cz ?? safe, 0); cx = x; cy = y }

  for (const seg of segments) {
    const ax = seg.x1 - s.x0, ay = seg.y1 - s.y0, az = seg.z1 - s.z0
    const bx = seg.x2 - s.x0, by = seg.y2 - s.y0, bz = seg.z2 - s.z0

    if (seg.kind === 'rapid') {
      rapidZ(safe)
      if (Math.abs(ax - (cx ?? NaN)) > 1e-4 || Math.abs(ay - (cy ?? NaN)) > 1e-4) rapidXY(ax, ay)
      continue
    }

    // 抬到安全面再横移（避免在材料里横穿）
    if (cx === null || Math.abs(cx - ax) > 1e-4 || Math.abs(cy - ay) > 1e-4) {
      rapidZ(safe)
      rapidXY(ax, ay)
    }
    if (cz === null) rapidZ(safe)

    if (az < cz - 1e-4) {
      const dx = bx - (cx as number), dy = by - (cy as number)
      const horiz = Math.hypot(dx, dy)
      const depth = (cz as number) - az
      if (post.ramp && horiz > depth * 0.5) {
        // 斜插：沿第一段切削方向下刀，长度足够才斜插（否则退回垂直下刀）
        push('cut', cx as number, cy as number, cz as number, bx, by, az, p.plunge)
        cx = bx; cy = by; cz = az
        continue
      }
      // 长距离下刀（多由安全面回到层深）先快速降到目标上方 2mm，再进给切入
      if (depth > 3) rapidZ(az + 2)
      push('cut', cx as number, cy as number, cz as number, ax, ay, az, p.plunge)
      cz = az
    } else if (az > (cz as number) + 1e-4) {
      rapidZ(az)
    }

    push('cut', cx as number, cy as number, cz as number, bx, by, bz, p.feed)
    cx = bx; cy = by; cz = bz
  }
  rapidZ(safe)
  return mv
}

export interface EmitInput extends PlanInput { progName: string; partName: string }

/** FANUC 0i 参考 NC */
export function emitGcode(o: EmitInput): string {
  const { progName, partName, stock, machine, tool, params: p, post } = o
  const moves = planMoves(o)
  const safe = +(p.safeZ - originShift(stock, post.origin).z0).toFixed(3)
  const toolNo = parseInt(tool.id.replace(/[^0-9]/g, ''), 10) || 1
  const L: string[] = []

  L.push('%')
  L.push(/^O\d+$/i.test(progName) ? progName.toUpperCase() : 'O0001')
  L.push(`(程序: ${progName})`)
  L.push(`(零件: ${partName})`)
  L.push(`(毛坯: ${stock.lenX.toFixed(1)}x${stock.lenY.toFixed(1)}x${stock.lenZ.toFixed(1)}mm)`)
  L.push(`(材料: ${stock.material})`)
  L.push(`(机床: ${machine.control})`)
  L.push(`(轴构型: ${machine.config})`)
  L.push(`(原点: ${originLabel(post.origin)})`)
  L.push(`(刀具: T${toolNo} ${tool.name} D${tool.diameter.toFixed(1)} / 刃长 ${tool.length} / 悬伸 ${tool.stickout})`)
  if (post.toolComp) L.push(`(刀长补偿: G43 H${toolNo} — 必须与刀库中 T${toolNo} 实测刀长一致，否则 Z 全错)`)
  else L.push('(未启用刀长补偿：本程序假设刀具已装好、对刀完成，Z 以刀尖为基准)')
  L.push(`(下刀: ${post.ramp ? '斜插' : '垂直'}；冷却: ${post.coolant ? 'M08 开' : '不开（手动）'})`)
  L.push('(上机前: 空运行抬 Z100 → 单段 1% 倍率 → 首件留 0.3mm 余量)')
  L.push('N10 G17 G21 G40 G49 G80 G90')
  L.push(machine.wcs || 'G54')
  if (post.toolComp) {
    L.push(`T${toolNo}`)
    L.push('M06')
  }
  L.push(`S${Math.round(p.spindle)} M03`)
  L.push(post.toolComp ? `G0 G43 H${toolNo} Z${f3(safe)}` : `G0 Z${f3(safe)}`)
  if (post.coolant) L.push('M08')
  if (p.comp === 'controller') {
    L.push('(半径补偿：机床 G41 生效，请在偏置表中设定 D = 刀具半径)')
    L.push(`G41 D${toolNo}`)
  }

  for (const m of moves) {
    if (m.kind === 'rapid') {
      if (Math.abs(m.z2 - m.z1) > 1e-4) L.push(`G0 Z${f3(m.z2)}`)
      if (Math.abs(m.x2 - m.x1) > 1e-4 || Math.abs(m.y2 - m.y1) > 1e-4) {
        L.push(`G0 X${f3(m.x2)} Y${f3(m.y2)}`)
      }
    } else {
      const dz = Math.abs(m.z2 - m.z1) > 1e-4 ? ` Z${f3(m.z2)}` : ''
      L.push(`G1 X${f3(m.x2)} Y${f3(m.y2)}${dz} F${Math.round(m.feed)}`)
    }
  }

  L.push(`G0 Z${f3(safe)}`)
  if (p.comp === 'controller') L.push('G40')
  if (post.coolant) L.push('M09')
  L.push('M05')
  L.push('G91 G28 Z0.')
  L.push('G90')
  L.push('M30')
  L.push('%')
  return L.join('\n')
}

// ---------------- 加工时间估算 ----------------

export interface TimeBreakdown {
  cutLen: number      // mm
  rapidLen: number    // mm
  cutMin: number
  rapidMin: number
  totalMin: number
}

/** 按实际运动序列算时间：切削走 F，快速走快速速度，下刀段走下刀进给 */
export function timeOfMoves(moves: Move[], params: OpParams, post: PostOptions): TimeBreakdown {
  let cutLen = 0, rapidLen = 0, cutMin = 0, rapidMin = 0
  for (const m of moves) {
    const len = moveLen(m)
    if (len < 1e-6) continue
    const rate = moveRate(m, params, post)
    if (m.kind === 'rapid') {
      rapidLen += len
      rapidMin += rate > 0 ? len / rate : 0
    } else {
      cutLen += len
      cutMin += rate > 0 ? len / rate : 0
    }
  }
  return { cutLen, rapidLen: +rapidLen.toFixed(1), cutMin, rapidMin, totalMin: cutMin + rapidMin }
}
