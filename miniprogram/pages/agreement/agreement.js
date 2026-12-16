/**
 * pages/agreement · 协议页（批B 2026-12-16）
 *
 * 三份协议同页切换：隐私政策 / 用户协议 / 声纹授权（顶部 tab 对标截图四）。
 * 内容来自 GET /v1/agreements（公开端点），商家后台「协议内容」卡编辑后即时生效；
 * 接口不可达时显示重试（协议是合规内容，不用内置兜底文本，避免展示过期口径）。
 * 轻量行级渲染器：小标题（「一、」开头）/ 编号条目（「1.」开头）/ 正文段，
 * 不引 markdown 库（包体积 + 审核风险）。
 */
const api = require('../../utils/api')

const TABS = [
  { key: 'privacy', label: '隐私政策', field: 'privacy', nav: '用户协议与隐私政策' },
  { key: 'user', label: '用户协议', field: 'user_agreement', nav: '用户协议与隐私政策' },
  { key: 'voice', label: '声纹授权', field: 'voice', nav: '声纹授权协议' }
]

// 行级解析：小标题行 → h；编号条目 → li；连续正文行合并为段（段内 \n 保留）；
// 首块（协议名）→ title。空行 = 分段边界。
function parseBlocks(text) {
  const out = []
  const lines = String(text || '').split('\n')
  let buf = []
  let first = true
  const flush = () => {
    if (buf.length) {
      out.push({ t: first ? 'title' : 'p', s: buf.join('\n') })
      first = false
      buf = []
    }
  }
  lines.forEach((raw) => {
    const line = raw.trim()
    if (!line) { flush(); return }
    if (/^[一二三四五六七八九十]+、/.test(line)) { flush(); out.push({ t: 'h', s: line }); first = false; return }
    if (/^\d+\./.test(line)) { flush(); out.push({ t: 'li', s: line }); first = false; return }
    buf.push(line)
  })
  flush()
  return out
}

Page({
  data: {
    tabs: TABS.map(function (t) { return { key: t.key, label: t.label } }),
    tab: 'privacy',
    blocks: [],
    updatedAt: '',
    loading: true,
    failed: false
  },

  onLoad(options) {
    this._unloaded = false
    const key = (options && options.tab) || 'privacy'
    this.setData({ tab: TABS.some((t) => t.key === key) ? key : 'privacy' })
    this.fetch()
  },

  onUnload() {
    this._unloaded = true
  },

  fetch() {
    this.setData({ loading: true, failed: false })
    api.getAgreements()
      .then((docs) => {
        if (this._unloaded) return
        this._docs = docs || {}
        this.applyTab()
        this.setData({ loading: false })
      })
      .catch(() => {
        if (!this._unloaded) this.setData({ loading: false, failed: true })
      })
  },

  retry() {
    this.fetch()
  },

  switchTab(e) {
    const key = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab) || 'privacy'
    if (key === this.data.tab) return
    this.setData({ tab: key })
    this.applyTab()
  },

  applyTab() {
    const def = TABS.find((t) => t.key === this.data.tab) || TABS[0]
    const text = this._docs ? (this._docs[def.field] || '') : ''
    const updatedAt = this._docs && this._docs.updated_at ? this._docs.updated_at : ''
    this.setData({ blocks: parseBlocks(text), updatedAt: updatedAt })
    if (wx.setNavigationBarTitle) wx.setNavigationBarTitle({ title: def.nav })
  }
})
