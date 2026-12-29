<script setup lang="ts">
import { computed } from 'vue'
import { t } from '../i18n'
import { buildMatrix, type Coolant, type Material } from '../core/materials'

const props = defineProps<{
  mats: Material[]
  coolants: Coolant[]
  dia: number
  flutes: number
  maxSpindle: number
  maxFeed: number
  toolFactor: number
  toolMaxRpm: number
  toolName: string
  curMat: string
  curCoolant: string
  ap: number
  ae: number
  pAvail: number
  feedScale: number
}>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'apply', mat: string, coolant: string): void }>()

const rows = computed(() =>
  buildMatrix(props.mats, props.coolants, props.dia, props.flutes, props.maxSpindle, props.maxFeed,
    props.toolFactor, props.toolMaxRpm, { ap: props.ap, ae: props.ae }, props.pAvail, props.feedScale)
)
</script>

<template>
  <div class="wrap" @click.self="$emit('close')">
    <div class="dlg">
      <div class="top">
        <b>{{ t('材料 × 冷却液 联动表') }}</b>
        <span class="sub">
          {{ toolName }} · D{{ dia }} · {{ flutes }} 刃 · vc 系数 {{ toolFactor }} · ap {{ ap }} / ae {{ ae }} mm · 可用功率 {{ pAvail }} kW
        </span>
        <span class="sp"></span>
        <button class="x" @click="$emit('close')">{{ t('关闭') }}</button>
      </div>
      <div class="body">
        <table>
          <thead>
            <tr>
              <th class="mat">{{ t('材料 \\ 冷却液') }}</th>
              <th v-for="c in coolants" :key="c.id">
                <div class="ch">{{ t(c.name) }}</div>
                <div class="cf">×{{ c.factor }}</div>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in rows" :key="r.material">
              <td class="mat">{{ t(r.material) }}</td>
              <td v-for="(cell, j) in r.cells" :key="j"
                  class="cell" :class="{ on: r.material === curMat && coolants[j].id === curCoolant }"
                  @click="emit('apply', r.material, coolants[j].id)">
                <div class="n">{{ cell.n }} <span>rpm</span></div>
                <div class="f">F {{ cell.f }}</div>
                <div class="vc" :class="{ clamp: cell.clamped }">vc {{ cell.vcEff }}{{ cell.clamped ? ' · 已限幅' : '' }}</div>
                <div class="pw" :class="{ over: cell.clampedP }">P {{ cell.P }} kW{{ cell.clampedP ? ' · 超功率' : '' }}</div>
              </td>
            </tr>
          </tbody>
        </table>
        <div class="hint">
          {{ t('点击任意格子即套用该组合（材料 + 冷却液 → 转速/进给）。转速同时受刀具最高转速与机床上限约束。') }}
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.wrap { position: fixed; inset: 0; z-index: 8300; background: rgba(23, 33, 46, .32); display: grid; place-items: center; }
.dlg { width: min(1000px, 96vw); max-height: 86vh; background: #fff; border: 1px solid #dde3ea; border-radius: 10px; display: flex; flex-direction: column; box-shadow: 0 24px 60px rgba(20, 33, 50, .18); }
.top { display: flex; align-items: center; gap: 10px; padding: 12px 16px; border-bottom: 1px solid #e8edf3; }
.top b { font-size: 14.5px; color: #0b4ea2; }
.sub { font-size: 11.5px; color: #7a8794; }
.sp { flex: 1; }
.x { background: #fff; color: #1d232b; border: 1px solid #cdd5df; border-radius: 5px; padding: 5px 10px; cursor: pointer; font-size: 12px; }
.body { overflow: auto; padding: 12px 16px 18px; }
table { width: 100%; border-collapse: separate; border-spacing: 6px; }
th { font-size: 11.5px; color: #5b6773; font-weight: 500; text-align: center; padding: 4px; }
th.mat, td.mat { text-align: left; color: #0b4ea2; font-size: 12.5px; white-space: nowrap; padding-right: 10px; }
.ch { font-size: 12.5px; color: #1d232b; }
.cf { font-size: 11px; color: #7a8794; }
td.cell {
  border: 1px solid #e2e8ef; border-radius: 6px; padding: 8px 10px; text-align: center;
  cursor: pointer; background: #fbfcfe; min-width: 108px;
}
td.cell:hover { background: #eef4ff; border-color: #9dc0f0; }
td.cell.on { background: #e3eefc; border-color: #1677ff; }
.n { font: 600 14px "Cascadia Mono", Consolas, monospace; color: #1d232b; }
.n span { font-size: 10px; color: #7a8794; font-weight: 400; }
.f { font-size: 11.5px; color: #5b6773; margin-top: 2px; }
.vc { font-size: 10.5px; color: #7a8794; margin-top: 3px; }
.vc.clamp { color: #b26a00; }
.pw { font-size: 10.5px; color: #7a8794; margin-top: 1px; }
.pw.over { color: #c0392b; font-weight: 600; }
.hint { margin-top: 10px; font-size: 11.5px; color: #7a8794; }
</style>
