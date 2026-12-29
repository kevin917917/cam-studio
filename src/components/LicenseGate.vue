<script setup lang="ts">
import { onMounted, ref, computed } from 'vue'
import { activate, getState, signPayment, type LicState } from '../core/license'
import { lang } from '../i18n'

const emit = defineEmits<{ (e: 'activated'): void }>()
const st = ref<LicState | null>(null)

const L = computed(() => lang.value === 'en'
  ? {
      title: 'Trial period ended · software locked',
      sub1: 'The 400-day trial on this machine has expired. Pay the one-time licence fee of ',
      sub2: ' to unlock this machine permanently.',
      alipayTip: 'Scan and pay with Alipay',
      payLine: 'Open Alipay → Scan → pay ¥',
      noteLine: 'Please put the machine code in the payment note: ',
      machine: 'Machine code',
      mode: 'Licence',
      modeVal: 'One-time purchase · permanent · bound to this machine',
      paid: 'I have paid',
      paidDone: 'Code shown (click again to refresh)',
      codeLbl: 'Activation code',
      copy: 'Copy code',
      fill: 'Fill in',
      inputLbl: 'Enter the activation code',
      doActivate: 'Activate and continue',
      copied: 'Copied: ',
      foot: 'The activation code is bound to this machine code; a new machine needs a new licence. If activation fails after payment, contact support with the machine code.'
    }
  : {
      title: '试用期已结束 · 软件已锁定',
      sub1: '本机试用 400 天已用完。支付一次性授权费 ',
      sub2: ' 后永久激活本机。',
      alipayTip: '推荐使用支付宝扫码支付',
      payLine: '打开【支付宝】→ 扫一扫 → 支付 ¥',
      noteLine: '付款备注请填机器码：',
      machine: '机器码',
      mode: '授权方式',
      modeVal: '一次性买断 · 永久使用 · 单机绑定',
      paid: '我已支付',
      paidDone: '已显示激活密码（可再次点击刷新）',
      codeLbl: '激活密码',
      copy: '复制密码',
      fill: '一键填入',
      inputLbl: '输入激活密码',
      doActivate: '激活并进入软件',
      copied: '已复制：',
      foot: '激活密码与本机机器码绑定，换机需重新授权。付款后如无法激活，请联系技术支持并提供机器码。'
    })
const code = ref('')
const input = ref('')
const msg = ref('')
const paid = ref(false)
const busy = ref(false)

onMounted(async () => { st.value = await getState() })

async function onPaid() {
  busy.value = true
  code.value = await signPayment(st.value!.machine)
  paid.value = true
  busy.value = false
}

async function onActivate() {
  busy.value = true
  const r = await activate(input.value, st.value!.machine)
  msg.value = r.msg
  busy.value = false
  if (r.ok) setTimeout(() => emit('activated'), 600)
}

function copyAll(t: string) {
  navigator.clipboard?.writeText(t)
  msg.value = L.value.copied + t
}
</script>

<template>
  <div class="lock">
    <div class="card">
      <div class="hdr">
        <div class="ttl">{{ L.title }}</div>
        <div class="sub">
          {{ L.sub1 }}<b>¥{{ st?.price ?? '9.90' }}</b>{{ L.sub2 }}
        </div>
      </div>

      <div class="grid">
        <div class="pay">
          <div class="alipay">
            <span class="logo">支付宝</span>
            <span class="tip">{{ L.alipayTip }}</span>
          </div>
          <img class="qr" src="/pay/alipay.jpg" alt="支付宝收款码" />
          <div class="hintline">{{ L.payLine }}{{ st?.price ?? '9.90' }}</div>
          <div class="hintline dim">{{ L.noteLine }}<b>{{ st?.machine }}</b></div>
        </div>

        <div class="act">
          <div class="row"><span>{{ L.machine }}</span><b>{{ st?.machine }}</b></div>
          <div class="row"><span>{{ L.mode }}</span><b>{{ L.modeVal }}</b></div>

          <button class="btn pay-btn" :disabled="busy" @click="onPaid">
            {{ paid ? L.paidDone : L.paid }}
          </button>

          <div v-if="paid" class="codebox">
            <div class="lbl">{{ L.codeLbl }}</div>
            <div class="code">{{ code }}</div>
            <button class="btn mini" @click="copyAll(code)">{{ L.copy }}</button>
            <button class="btn mini" @click="input = code">{{ L.fill }}</button>
          </div>

          <div class="lbl" style="margin-top:14px">{{ L.inputLbl }}</div>
          <input v-model="input" class="ipt" placeholder="XXXX-XXXX-XXXX-XXXX" spellcheck="false" />
          <button class="btn ok" :disabled="busy || !input" @click="onActivate">{{ L.doActivate }}</button>
          <div class="msg" v-if="msg">{{ msg }}</div>

          <div class="foot">{{ L.foot }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.lock {
  position: fixed; inset: 0; z-index: 9000; display: grid; place-items: center;
  background: radial-gradient(1200px 600px at 50% 0%, #22303f, #0d1116 70%);
}
.card {
  width: min(920px, 94vw); background: #171d25; border: 1px solid #2e3844; border-radius: 12px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, .55); overflow: hidden;
}
.hdr { padding: 20px 26px 14px; border-bottom: 1px solid #262f3a; }
.ttl { font-size: 20px; font-weight: 700; color: #ffd166; letter-spacing: .5px; }
.sub { margin-top: 8px; color: #9fb0c2; font-size: 13px; line-height: 1.7; }
.sub b { color: #ffd166; font-size: 15px; }
.grid { display: grid; grid-template-columns: 340px 1fr; gap: 22px; padding: 20px 26px 24px; }
.pay { display: flex; flex-direction: column; align-items: center; }
.alipay { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.logo { background: #1677ff; color: #fff; font-weight: 700; font-size: 12px; padding: 3px 8px; border-radius: 4px; }
.tip { color: #cfe3ff; font-size: 12.5px; }
.qr { width: 258px; height: auto; border-radius: 6px; background: #fff; padding: 6px; }
.hintline { margin-top: 9px; font-size: 12px; color: #cbd8e6; text-align: center; }
.hintline.dim { color: #8b9aab; }
.hintline b { color: #ffd166; }
.act { display: flex; flex-direction: column; }
.row { display: flex; justify-content: space-between; font-size: 12.5px; color: #8b9aab; padding: 6px 0; border-bottom: 1px dashed #26303b; }
.row span { white-space: nowrap; margin-right: 10px; }
.row b { color: #dfe7f0; font-weight: 500; text-align: right; }
.btn {
  margin-top: 14px; padding: 10px 14px; border-radius: 6px; cursor: pointer; font-size: 13.5px;
  background: #2b3541; color: #dfe7f0; border: 1px solid #3a4654;
}
.btn:hover { background: #35414f; }
.pay-btn { background: #1677ff; border-color: #3d8bff; color: #fff; font-weight: 600; }
.ok { background: #2ea043; border-color: #3fb950; color: #fff; font-weight: 600; }
.mini { margin-top: 8px; padding: 5px 10px; font-size: 12px; }
.codebox { margin-top: 12px; padding: 12px; background: #10161d; border: 1px solid #2c3742; border-radius: 6px; }
.lbl { font-size: 12px; color: #8b9aab; margin-bottom: 6px; }
.code { font: 16px/1.4 "Cascadia Mono", Consolas, monospace; color: #7ee787; letter-spacing: 1px; }
.ipt {
  padding: 10px 12px; border-radius: 6px; background: #0f151c; color: #dfe7f0;
  border: 1px solid #34404d; font: 15px "Cascadia Mono", Consolas, monospace; letter-spacing: 1px;
}
.ipt:focus { outline: none; border-color: #1677ff; }
.msg { margin-top: 10px; font-size: 12.5px; color: #ffd166; }
.foot { margin-top: auto; padding-top: 14px; font-size: 11.5px; color: #6f7f90; line-height: 1.7; }
</style>

<style scoped>
/* 浅色主题覆盖 */
.lock { background: linear-gradient(180deg, #f7f9fc, #e9eef5); }
.card { background: #fff; border-color: #dde3ea; box-shadow: 0 18px 44px rgba(20, 33, 50, .12); }
.hdr { border-bottom-color: #e8edf3; }
.ttl { color: #b26a00; }
.sub { color: #5b6773; }
.sub b { color: #b26a00; }
.tip { color: #37607f; }
.hintline { color: #3c4856; }
.hintline.dim { color: #6b7785; }
.hintline b { color: #0b4ea2; }
.row { color: #6b7785; border-bottom-color: #eef1f5; }
.row b { color: #0b4ea2; }
.btn { background: #fff; color: #1d232b; border-color: #cdd5df; }
.btn:hover { background: #f2f6fd; }
.pay-btn { background: #1677ff; border-color: #1677ff; color: #fff; }
.ok { background: #1f883d; border-color: #1f883d; color: #fff; }
.codebox { background: #f6f8fa; border-color: #dde3ea; }
.lbl { color: #6b7785; }
.code { color: #1a7f37; }
.ipt { background: #fff; color: #1d232b; border-color: #cdd5df; }
.ipt:focus { border-color: #1677ff; }
.msg { color: #b26a00; }
.foot { color: #7a8794; }
</style>
