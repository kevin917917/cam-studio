<script setup lang="ts">
import { ref } from 'vue'
import { lang, t } from '../i18n'
import { DEFAULT_MATERIALS, saveMaterials, type Material } from '../core/materials'

const props = defineProps<{ list: Material[]; current: string }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'saved', list: Material[], name: string): void }>()

const rows = ref<Material[]>(props.list.map((m) => ({ ...m })))
const err = ref('')

function add() {
  rows.value.push({ id: 'm' + Date.now(), name: lang.value === 'en' ? 'New material' : '新材料', vc: 150, fz: 0.05, kc: 2000, vcDrill: 60, fDrill: 0.06, note: '' })
}

function remove(i: number) {
  if (rows.value.length <= 1) { err.value = t('至少要保留一种材料'); return }
  const removed = rows.value[i]
  rows.value.splice(i, 1)
  if (removed.name === props.current && rows.value[0]) err.value = t('当前选中的材料已删除，保存后将切到第一种')
}

function reset() {
  rows.value = DEFAULT_MATERIALS.map((m) => ({ ...m }))
  err.value = t('已恢复默认材料，点保存生效')
}

function save() {
  const clean: Material[] = []
  for (const r of rows.value) {
    const name = (r.name || '').trim()
    if (!name) { err.value = t('材料名不能为空'); return }
    if (clean.some((c) => c.name === name)) { err.value = t('材料名重复：{0}', name); return }
    if (!(r.vc > 0) || !(r.fz > 0)) { err.value = t('切削线速度与每齿进给必须大于 0'); return }
    clean.push({
      id: r.id || 'm' + Math.random().toString(36).slice(2, 8), name, vc: +r.vc, fz: +r.fz,
      kc: +r.kc > 0 ? +r.kc : 2000,
      vcDrill: +r.vcDrill > 0 ? +r.vcDrill : Math.round(+r.vc * 0.4),
      fDrill: +r.fDrill > 0 ? +r.fDrill : 0.06,
      note: r.note || ''
    })
  }
  saveMaterials(clean)
  const keep = clean.find((c) => c.name === props.current) ? props.current : clean[0].name
  emit('saved', clean, keep)
}
</script>

<template>
  <div class="wrap" @click.self="$emit('close')">
    <div class="dlg">
      <div class="top">
        <b>{{ t('材料库') }}</b>
        <span class="sub">{{ t('切削线速度 vc 与每齿进给 fz 用于反算转速/进给') }}</span>
        <span class="sp"></span>
        <button class="x" @click="$emit('close')">{{ t('关闭') }}</button>
      </div>

      <div class="body">
        <table>
          <thead>
            <tr>
              <th style="width:4.5%">#</th>
              <th style="width:17%">{{ t('材料名称') }}</th>
              <th style="width:10.5%">{{ t('vc (m/min)') }}</th>
              <th style="width:10.5%">{{ t('fz (mm/z)') }}</th>
              <th style="width:11.5%">{{ t('kc (N/mm²)') }}</th>
              <th style="width:11%">{{ t('钻孔 vc') }}</th>
              <th style="width:11.5%">{{ t('钻孔 f (mm/r)') }}</th>
              <th style="width:19%">{{ t('备注') }}</th>
              <th style="width:4.5%"></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in rows" :key="r.id">
              <td class="idx">{{ i + 1 }}</td>
              <td><input v-model="r.name" :class="{ cur: r.name === current }" /></td>
              <td><input type="number" step="10" min="1" v-model.number="r.vc" /></td>
              <td><input type="number" step="0.01" min="0.01" v-model.number="r.fz" /></td>
              <td><input type="number" step="100" min="1" v-model.number="r.kc" /></td>
              <td><input type="number" step="5" min="1" v-model.number="r.vcDrill" /></td>
              <td><input type="number" step="0.01" min="0.01" v-model.number="r.fDrill" /></td>
              <td><input v-model="r.note" /></td>
              <td><button class="del" @click="remove(i)">✕</button></td>
            </tr>
          </tbody>
        </table>
        <div class="msg" v-if="err">{{ err }}</div>
      </div>

      <div class="foot">
        <button @click="add">{{ t('新增材料') }}</button>
        <button @click="reset">{{ t('恢复默认') }}</button>
        <span class="sp"></span>
        <button class="primary" @click="save">{{ t('保存并应用') }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.wrap { position: fixed; inset: 0; z-index: 8300; background: rgba(23, 33, 46, .32); display: grid; place-items: center; }
.dlg { width: min(880px, 94vw); max-height: 86vh; background: #fff; border: 1px solid #dde3ea; border-radius: 10px; display: flex; flex-direction: column; box-shadow: 0 24px 60px rgba(20, 33, 50, .18); }
.top { display: flex; align-items: center; gap: 10px; padding: 12px 16px; border-bottom: 1px solid #e8edf3; }
.top b { font-size: 14.5px; color: #0b4ea2; }
.sub { font-size: 11.5px; color: #7a8794; }
.sp { flex: 1; }
.x { background: #fff; color: #1d232b; border: 1px solid #cdd5df; border-radius: 5px; padding: 5px 10px; cursor: pointer; font-size: 12px; }
.body { overflow: auto; padding: 12px 16px; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
th, td { border-bottom: 1px solid #eef1f5; padding: 5px 5px; text-align: left; font-size: 12.5px; color: #5b6773; }
th { color: #7a8794; font-weight: 500; font-size: 11px; }
.idx { color: #9aa7b4; text-align: center; }
input { width: 100%; min-width: 0; box-sizing: border-box; background: #fff; border: 1px solid #cdd5df; border-radius: 4px; padding: 5px 6px; font-size: 12px; color: #1d232b; }
input:focus { outline: none; border-color: #1677ff; box-shadow: 0 0 0 2px rgba(22,119,255,.12); }
input.cur { border-color: #1677ff; color: #0b4ea2; font-weight: 600; }
.del { background: #fff; border: 1px solid #f0c2b4; color: #b23b1a; border-radius: 4px; width: 26px; height: 24px; cursor: pointer; }
.del:hover { background: #fff1ec; }
.msg { margin-top: 10px; font-size: 12px; color: #b26a00; background: #fff8e6; border: 1px solid #f0d9a8; border-radius: 5px; padding: 6px 9px; }
.foot { display: flex; gap: 8px; padding: 10px 16px; border-top: 1px solid #e8edf3; }
.foot button { background: #fff; border: 1px solid #cdd5df; border-radius: 5px; padding: 6px 12px; cursor: pointer; font-size: 12.5px; }
.foot button.primary { background: #1677ff; border-color: #1677ff; color: #fff; }
</style>
