/** 刀具库：每把刀带自己的材质/涂层与 vc 系数（乘在材料基准 vc 上） */
import type { Tool } from './types'

export interface ToolItem extends Tool {
  coating: string    // 基体/涂层，如"硬质合金·TiAlN"
  vcFactor: number   // vc 系数：涂层刀 1.1~1.2、无涂层 1.0、高速钢 0.4~0.5
  maxRpm: number     // 刀具允许的最高转速（0 = 不限）
}

const KEY = 'camstudio.tools'

export const DEFAULT_TOOLS: ToolItem[] = [
  {
    id: 'T1003', name: '平底立铣刀 D6', type: 'flat', diameter: 6, flutes: 3,
    length: 20, stickout: 35, holderDia: 16,
    coating: '硬质合金·TiAlN', vcFactor: 1.15, maxRpm: 12000
  },
  {
    id: 'T1010', name: '平底立铣刀 D3', type: 'flat', diameter: 3, flutes: 3,
    length: 12, stickout: 30, holderDia: 12,
    coating: '硬质合金·无涂层', vcFactor: 1.0, maxRpm: 18000
  },
  {
    id: 'T1020', name: '平底立铣刀 D1（精修）', type: 'flat', diameter: 1, flutes: 2,
    length: 4, stickout: 25, holderDia: 10,
    coating: '硬质合金·无涂层', vcFactor: 0.9, maxRpm: 24000
  },
  {
    id: 'T9001', name: '高速钢立铣刀 D8', type: 'flat', diameter: 8, flutes: 4,
    length: 25, stickout: 40, holderDia: 16,
    coating: '高速钢(HSS)', vcFactor: 0.45, maxRpm: 4000
  }
]

export function loadTools(): ToolItem[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const arr = JSON.parse(raw) as ToolItem[]
      if (Array.isArray(arr) && arr.length) return arr
    }
  } catch { /* 忽略损坏数据 */ }
  return DEFAULT_TOOLS.map((t) => ({ ...t }))
}

export function saveTools(list: ToolItem[]) {
  localStorage.setItem(KEY, JSON.stringify(list))
}

export function toTool(t: ToolItem): Tool {
  return {
    id: t.id, name: t.name, type: 'flat', diameter: t.diameter, flutes: t.flutes,
    length: t.length, stickout: t.stickout, holderDia: t.holderDia
  }
}
