<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '../i18n'
import { drillCalc, tapCalc, type Material } from '../core/materials'

const props = defineProps<{
  mats: Material[]
  dia: number
  pitch: number
  maxSpindle: number
  maxFeed: number
  toolFactor: number
  coolantFactor: number
  toolMaxRpm: number
  curMat: string
}>()
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'apply', mat: string, kind: 'drill' | 'tap', n: number, f: number): void
}>()

const ddia = ref(props.dia > 0 ? props.dia : 6)
const pitch = ref(props.pitch > 0 ? props.pitch : 1.25)

const rows = computed(() =>
  props.mats.map((m) => ({
    mat: m.name,
    drill: drillCalc(m, ddia.value, props.maxSpindle, props.toolFactor, props.coolantFactor, props.toolMaxRpm),
    tap: tapCalc(m, ddia.value, pitch.value, props.maxSpindle, props.toolFactor, props.coolantFactor, props.toolMaxRpm)
  }))
)
</script>

<template>
  <div class="wrap" @click.self="$emit('close')">
    <div class="dlg">
      <div class="top">
        <b>{{ t('钻孔 / 攻丝参数表') }}</b>
        <span class="sp"></span>
        <button class="x" @click="$emit('close')">{{ t('关闭') }}</button>
      </div>
      <div class="body">
        <div class="inp">
          <label>{{ t('钻头/丝锥直径 (mm)') }}</label>
          <input type="number" step="0.1" min="0.5" v-model.number="ddia" />
          <label>{{ t('螺距 P (mm)') }}</label>
          <input type="number" step="0.25" min="0.25" v-model.number="pitch" />
          <span class="tip">{{ t('攻丝 vc 取钻孔的 0.5 倍；F = n × 螺距（刚性攻丝必须一致）') }}</span>
        </div>

        <table>
          <thead>
            <tr>
              <th class="mat">{{ t('材料') }}</th>
              <th>{{ t('钻孔 G81/G83') }}<div class="h">n rpm / F mm/min</div></th>
              <th>{{ t('攻丝 G84') }}<div class="h">n rpm / F mm/min</div></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.mat">
              <td class="mat">{{ t(r.mat) }}</td>
              <td class="cell" :class="{ on: r.mat === curMat }" @click="emit('apply', r.mat, 'drill', r.drill.n, r.drill.f)">
                <div class="n">{{ r.drill.n }} <span>rpm</span></div>
                <div class="f">F {{ r.drill.f }}</div>
                <div class="v">vc {{ r.drill.vcEff }}</div>
              </td>
              <td class="cell" :class="{ on: r.mat === curMat }" @click="emit('apply', r.mat, 'tap', r.tap.n, r.tap.f)">
                <div class="n">{{ r.tap.n }} <span>rpm</span></div>
                <div class="f">F {{ r.tap.f }}</div>
                <div class="v">vc {{ r.tap.vcEff }}</div>
              </td>
            </tr>
          </tbody>
        </table>
        <div class="hint">{{ t('点单元格即套用该材料的转速与进给；G83 深孔请按每次 3×D 退刀自行加 Q 值。') }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.wrap { position: fixed; inset: 0; z-index: 8300; background: rgba(23, 33, 46, .32); display: grid; place-items: center; }
.dlg { width: min(780px, 94vw); max-height: 86vh; background: #fff; border: 1px solid #dde3ea; border-radius: 10px; display: flex; flex-direction: column; box-shadow: 0 24px 60px rgba(20, 33, 50, .18); }
.top { display: flex; align-items: center; gap: 10px; padding: 12px 16px; border-bottom: 1px solid #e8edf3; }
.top b { font-size: 14.5px; color: #0b4ea2; }
.sp { flex: 1; }
.x { background: #fff; color: #1d232b; border: 1px solid #cdd5df; border-radius: 5px; padding: 5px 10px; cursor: pointer; font-size: 12px; }
.body { overflow: auto; padding: 12px 16px 16px; }
.inp { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; flex-wrap: wrap; }
.inp label { font-size: 12px; color: #5b6773; }
.inp input { width: 78px; border: 1px solid #cdd5df; border-radius: 4px; padding: 4px 6px; font-size: 12.5px; }
.inp input:focus { outline: none; border-color: #1677ff; box-shadow: 0 0 0 2px rgba(22,119,255,.12); }
.tip { font-size: 11px; color: #8b97a4; }
table { width: 100%; border-collapse: separate; border-spacing: 6px; }
th { font-size: 11.5px; color: #5b6773; font-weight: 500; text-align: center; padding: 4px; }
th .h { font-size: 10px; color: #9aa7b4; font-weight: 400; }
th.mat, td.mat { text-align: left; color: #0b4ea2; font-size: 12.5px; white-space: nowrap; }
td.cell { border: 1px solid #e2e8ef; border-radius: 6px; padding: 8px 10px; text-align: center; cursor: pointer; background: #fbfcfe; }
td.cell:hover { background: #eef4ff; border-color: #9dc0f0; }
td.cell.on { background: #e3eefc; border-color: #1677ff; }
.n { font: 600 14px "Cascadia Mono", Consolas, monospace; color: #1d232b; }
.n span { font-size: 10px; color: #7a8794; font-weight: 400; }
.f { font-size: 11.5px; color: #5b6773; margin-top: 2px; }
.v { font-size: 10.5px; color: #7a8794; margin-top: 3px; }
.hint { margin-top: 10px; font-size: 11.5px; color: #7a8794; }
</style>
