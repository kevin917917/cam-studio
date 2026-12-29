<script setup lang="ts">
import { ref } from 'vue'
import { lang, t } from '../i18n'
import { DEFAULT_TOOLS, saveTools, type ToolItem } from '../core/tools'

const props = defineProps<{ list: ToolItem[]; current: string }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'saved', list: ToolItem[], id: string): void }>()

const rows = ref<ToolItem[]>(props.list.map((x) => ({ ...x })))
const err = ref('')

function add() {
  rows.value.push({
    id: 'T' + (9000 + rows.value.length + 1), name: lang.value === 'en' ? 'New tool' : '新刀具',
    type: 'flat', diameter: 6, flutes: 3, length: 20, stickout: 35, holderDia: 16,
    coating: '硬质合金·无涂层', vcFactor: 1, maxRpm: 10000
  })
}
function remove(i: number) {
  if (rows.value.length <= 1) { err.value = t('至少要保留一把刀具'); return }
  const rm = rows.value[i]
  rows.value.splice(i, 1)
  if (rm.id === props.current) err.value = t('当前刀具已删除，保存后将切到第一把')
}
function reset() {
  rows.value = DEFAULT_TOOLS.map((x) => ({ ...x }))
  err.value = t('已恢复默认刀具，点保存生效')
}
function save() {
  const out: ToolItem[] = []
  for (const r of rows.value) {
    const name = (r.name || '').trim()
    if (!name) { err.value = t('刀具名不能为空'); return }
    if (!(r.diameter > 0) || !(r.vcFactor > 0)) { err.value = t('直径与 vc 系数必须大于 0'); return }
    out.push({ ...r, name, diameter: +r.diameter, flutes: Math.max(1, Math.round(r.flutes)), vcFactor: +r.vcFactor })
  }
  saveTools(out)
  const keep = out.find((x) => x.id === props.current) ? props.current : out[0].id
  emit('saved', out, keep)
}
</script>

<template>
  <div class="wrap" @click.self="$emit('close')">
    <div class="dlg">
      <div class="top">
        <b>{{ t('刀具库') }}</b>
        <span class="sub">{{ t('每把刀带自己的材质/涂层与 vc 系数，乘在材料基准 vc 上') }}</span>
        <span class="sp"></span>
        <button class="x" @click="$emit('close')">{{ t('关闭') }}</button>
      </div>
      <div class="body">
        <div class="tw">
        <table>
          <thead>
            <tr>
              <th style="width:6%">#</th>
              <th style="width:18%">{{ t('刀具名') }}</th>
              <th style="width:7%">D</th>
              <th style="width:6.5%">{{ t('刃数') }}</th>
              <th style="width:7%">{{ t('刃长') }}</th>
              <th style="width:7%">{{ t('悬伸') }}</th>
              <th style="width:7.6%">{{ t('刀柄D') }}</th>
              <th style="width:15.2%">{{ t('材质/涂层') }}</th>
              <th style="width:8.4%">{{ t('vc 系数') }}</th>
              <th style="width:11.4%">{{ t('最高转速') }}</th>
              <th style="width:5.4%"></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in rows" :key="r.id">
              <td class="idx">{{ r.id }}</td>
              <td><input v-model="r.name" :class="{ cur: r.id === current }" /></td>
              <td><input type="number" step="0.5" min="0.2" v-model.number="r.diameter" /></td>
              <td><input type="number" step="1" min="1" v-model.number="r.flutes" /></td>
              <td><input type="number" step="1" min="1" v-model.number="r.length" /></td>
              <td><input type="number" step="1" min="1" v-model.number="r.stickout" /></td>
              <td><input type="number" step="1" min="1" v-model.number="r.holderDia" /></td>
              <td><input v-model="r.coating" /></td>
              <td><input type="number" step="0.05" min="0.1" v-model.number="r.vcFactor" /></td>
              <td><input type="number" step="1000" min="0" v-model.number="r.maxRpm" /></td>
              <td><button class="del" @click="remove(i)">✕</button></td>
            </tr>
          </tbody>
        </table>
        </div>
        <div class="msg" v-if="err">{{ err }}</div>
        <div class="hint">{{ t('vc 系数参考：涂层硬质合金 1.1~1.2 · 无涂层硬质合金 1.0 · 高速钢 0.4~0.5') }}</div>
      </div>
      <div class="foot">
        <button @click="add">{{ t('新增刀具') }}</button>
        <button @click="reset">{{ t('恢复默认') }}</button>
        <span class="sp"></span>
        <button class="primary" @click="save">{{ t('保存并应用') }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.wrap { position: fixed; inset: 0; z-index: 8300; background: rgba(23, 33, 46, .32); display: grid; place-items: center; }
.dlg { width: min(1100px, 96vw); max-height: 88vh; background: #fff; border: 1px solid #dde3ea; border-radius: 10px; display: flex; flex-direction: column; box-shadow: 0 24px 60px rgba(20, 33, 50, .18); }
.top { display: flex; align-items: center; gap: 10px; padding: 12px 16px; border-bottom: 1px solid #e8edf3; }
.top b { font-size: 14.5px; color: #0b4ea2; }
.sub { font-size: 11.5px; color: #7a8794; }
.sp { flex: 1; }
.x { background: #fff; color: #1d232b; border: 1px solid #cdd5df; border-radius: 5px; padding: 5px 10px; cursor: pointer; font-size: 12px; }
.body { overflow: auto; padding: 12px 16px; }
.tw { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
th, td { border-bottom: 1px solid #eef1f5; padding: 5px 4px; text-align: left; font-size: 12px; color: #5b6773; }
th { color: #7a8794; font-weight: 500; font-size: 11px; }
.idx { color: #9aa7b4; text-align: center; font-size: 10.5px; }
input { width: 100%; min-width: 0; box-sizing: border-box; background: #fff; border: 1px solid #cdd5df; border-radius: 4px; padding: 4px 6px; font-size: 12px; color: #1d232b; }
input:focus { outline: none; border-color: #1677ff; box-shadow: 0 0 0 2px rgba(22,119,255,.12); }
input.cur { border-color: #1677ff; color: #0b4ea2; font-weight: 600; }
.del { background: #fff; border: 1px solid #f0c2b4; color: #b23b1a; border-radius: 4px; width: 24px; height: 22px; cursor: pointer; }
.msg { margin-top: 10px; font-size: 12px; color: #b26a00; background: #fff8e6; border: 1px solid #f0d9a8; border-radius: 5px; padding: 6px 9px; }
.hint { margin-top: 10px; font-size: 11.5px; color: #7a8794; }
.foot { display: flex; gap: 8px; padding: 10px 16px; border-top: 1px solid #e8edf3; }
.foot button { background: #fff; border: 1px solid #cdd5df; border-radius: 5px; padding: 6px 12px; cursor: pointer; font-size: 12.5px; }
.foot button.primary { background: #1677ff; border-color: #1677ff; color: #fff; }
</style>
