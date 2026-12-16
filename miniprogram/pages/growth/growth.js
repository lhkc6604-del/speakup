/**
 * pages/growth · 成长 Tab
 * GET /v1/growth/summary?month=YYYY-MM ＋ GET /v1/growth/history
 * calendar 元素：{date, checked, is_today, in_plan, future}
 * 渲染规则：checked=绿实心；is_today=橙色圆环叠加；in_plan 字段忽略（需求 9，2026-12-15：21 天计划展示已删）。
 * 批1：删「近 7 天得分趋势」区块（含空态占位与 trend 计算）；练习记录/打卡日历保留。
 */
const api = require('../../utils/api')
const fmt = require('../../utils/format')
const copy = require('../../utils/copy')
const nav = require('../../utils/nav')
const theme = require('../../utils/theme')

/** 审查 F-12：makeError 返回 {code,message,status}（无 error 字段），status 是数字即失败 */
function isErr(x) {
  return !x || !!x.error || typeof x.status === 'number'
}

// 练习记录筛选 chips：固定全套（2026-12-10 对齐审计，demo 0 条也显示；逐字与 demo 一致）
const HIST_CHIPS = [
  { name: '全部' },
  { name: '今日推荐' },
  { name: '复述总结' },
  { name: '随机话题' },
  { name: '求职面试' },
  { name: '职场沟通' },
  { name: '公开表达' },
  { name: '日常聊天' },
  { name: '商务对接' },
  { name: '冲突处理' }
]

Page({
  data: {
    themeCls: '', // 主题类（竹青/墨夜/日光白）· 首帧快照，避免闪白闪黑
    loading: true,
    failed: false,
    hasData: false,
    month: fmt.monthStr(),
    monthLabel: fmt.monthLabel(fmt.monthStr()),
    streak: 0,
    totalRounds: 0,
    avgScore: '—',
    // 龙哥 2026-12-11（阶段二）：主标题字号自适应类（按数字位数切换）
    titleCls: 'gt-title-md',
    cells: [],
    weekHeads: ['日', '一', '二', '三', '四', '五', '六'],
    canNext: false,
    shownHistory: [],
    historyFailed: false,
    histChips: HIST_CHIPS,
    activeHistChip: '全部',
    monthLoading: false, // 切月请求在途：日历略降透明度，别让旧月份的格子看起来像新月份
    // 批次D：门禁态（locked 时整页只出未激活卡）
  },

  onLoad() {
    this._unloaded = false
    this._loadedMonth = fmt.monthStr() // 日历上实际渲染着的月份（切月失败时退回它）
    this.setData({ month: fmt.monthStr(), monthLabel: fmt.monthLabel(fmt.monthStr()) })
  },

  onUnload() {
    this._unloaded = true
  },

  onShow() {
    theme.apply(this) // 主题同步：切换主题后回页即时生效
    // 需求 03：custom tabBar 路由/主题同步（组件自渲染，原生 setTabBarItem 已停用）
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().sync(theme.current())
    }
    this.load()
  },

  onPullDownRefresh() {
    this.load(true)
  },

  load(fromPull, fresh) {
    const that = this
    const seq = (this._seq = (this._seq || 0) + 1)
    // 首次显示加载态；之后回本页 / 切月都静默刷新（旧日历先留着，避免空态卡闪烁）
    if (!this.data.hasData) this.setData({ loading: true })
    const opt = { fresh: !!(fromPull || fresh) }
    api
      // 先确保有登录态再发请求：冷启动无 token 时省掉一轮「401 → 重登 → 重放」
      .ensureLogin()
      .catch(() => {})
      .then(() =>
        api.growthSummary(this.data.month, opt).catch((err) => err)
      )
      .then((res) => {
        if (that._unloaded || seq !== that._seq) {
          that.finishPull(fromPull) // 被更新的一次加载取代：下拉动画也要收起
          return
        }
        that.finishPull(fromPull)
        // 批1 v2：成长接口无门禁，gate_locked 特判与 gate 拉取一并移除
        // reject 后被 .catch((err) => err) 接住的 err 是 {code,message,status} 形状，
        // 没有 error 字段——审查 F-12：统一按 isErr + calendar 数组判定，避免假空日历
        if (isErr(res) || !Array.isArray(res.calendar)) {
          that.failLoad()
          return
        }
        that.apply(res)
        that.loadHistory(opt)
      })
      .catch(() => {
        if (that._unloaded || seq !== that._seq) {
          that.finishPull(fromPull)
          return
        }
        that.finishPull(fromPull)
        that.failLoad()
      })
  },

  finishPull(fromPull) {
    if (fromPull) wx.stopPullDownRefresh()
  },

  /**
   * 加载失败：没有数据 = 整页失败态（别在下面铺一屏「0 天 / 还没有记录」的假空态）；
   * 已有数据 = 顶部轻提示；切月失败 = 退回已经渲染着的那个月份，别让标题和格子对不上。
   */
  failLoad() {
    const patch = { loading: false, failed: true, monthLoading: false }
    if (this.data.month !== this._loadedMonth) {
      patch.month = this._loadedMonth
      patch.monthLabel = fmt.monthLabel(this._loadedMonth)
      patch.canNext = this._loadedMonth < fmt.monthStr()
      wx.showToast({ title: '这个月的数据加载失败，请稍后再试', icon: 'none' })
    }
    this.setData(patch)
  },

  /** 练习记录（一次拉全量记录，前端筛选；与月份无关，切月不重复请求） */
  loadHistory(opt) {
    const that = this
    api
      .growthHistory(null, opt)
      .then((res) => {
        if (that._unloaded) return
        // 审查 F-12 收尾：错误对象（{code,message,status}）不能当空历史静默吞掉
        if (isErr(res) || !Array.isArray(res.history)) {
          that.setData({ historyFailed: true })
          return
        }
        that.setData({ historyFailed: false })
        that.applyHistory(res.history)
      })
      .catch(() => {
        if (!that._unloaded) that.setData({ historyFailed: true })
      })
  },

  onRetryHistory() {
    this.loadHistory({ fresh: true })
  },

  applyHistory(rows) {
    // 练习记录（最新在前，最多展示 50 条）；源列表放页面实例上，只把筛选结果下发到视图
    const history = rows.slice(0, 50).map((r) => {
      const meta = copy.MODULE_META[r.module] || {}
      return {
        id: r.id,
        title: r.title || meta.label || '练习',
        // 审查 F-13：场景按服务端返回的 category（大类）归入筛选芯片
        moduleLabel:
          r.source === 'daily'
            ? '今日推荐'
            : r.module === 'scene'
            ? r.category || meta.label || '场景模拟'
            : meta.label || r.module || '练习',
        date: r.date || '',
        score: Number(r.total) || 0
      }
    })
    // 2026-12-10 对齐审计：筛选 chips 固定全套（demo 0 条记录也显示全部筛选标签），不再随历史动态增减
    this._history = history
    this.setData({ histChips: HIST_CHIPS })
    this.filterHistory(this.data.activeHistChip)
  },

  filterHistory(label) {
    const history = this._history || []
    const shown = label === '全部' ? history : history.filter((h) => h.moduleLabel === label)
    this.setData({ activeHistChip: label, shownHistory: shown })
  },

  tapHistChip(e) {
    this.filterHistory(e.currentTarget.dataset.chip || '全部')
  },

  goHistoryItem(e) {
    const id = Number(e.currentTarget.dataset.id)
    if (!id) return
    nav.push('/pages/report/report?round_id=' + id)
  },

  // 批1 v2：整页锁删除后 growth 无门禁态派生（gateView/gate 数据链一并移除）
  apply(res) {
    const calendar = res.calendar || []
    const cells = []

    // 本月 1 号是周几 → 前面补空格，保证日历对齐
    if (calendar.length) {
      const pad = fmt.weekdayOf(calendar[0].date)
      for (let i = 0; i < pad; i++) {
        cells.push({ key: 'pad-' + i, blank: true, day: '' })
      }
    }
    for (let i = 0; i < calendar.length; i++) {
      const d = calendar[i]
      // 已打卡 = 绿实心 > 未来 = 暗 > 其余；in_plan 字段忽略（需求 9，2026-12-15）
      let cls = 'day-empty'
      if (d.checked) cls = 'day-checked'
      else if (d.future) cls = 'day-future'
      cells.push({
        key: d.date || 'd' + i,
        blank: false,
        day: fmt.dayNum(d.date),
        date: d.date,
        cls: cls,
        today: !!d.is_today
      })
    }

    const nowMonth = fmt.monthStr()
    // 龙哥 2026-12-11（阶段二）：主标题「坚持 N 天，每次开口都算数」单行自适应——按数字位数选字号
    const streakNum = Number(res.streak || 0)
    const digitLen = String(Math.abs(streakNum)).length
    const titleCls = digitLen <= 2 ? 'gt-title-md' : (digitLen <= 4 ? 'gt-title-sm' : 'gt-title-xs')
    this._loadedMonth = this.data.month
    this.setData({
      loading: false,
      failed: false,
      hasData: true,
      monthLoading: false,
      streak: streakNum,
      titleCls: titleCls,
      totalRounds: Number(res.total_rounds || 0),
      avgScore: fmt.scoreText(res.avg_score),
      cells: cells,
      monthLabel: fmt.monthLabel(this.data.month),
      canNext: this.data.month < nowMonth
    })
  },

  shiftMonth(delta) {
    const month = fmt.shiftMonth(this.data.month, delta)
    if (month === this.data.month) return
    // 【轮2时序 P1】setData 回调部分环境不触发（v0.2.33 踩坑实录）：this.data
    // 随 setData 同步更新，load() 改为同步直调，monthLoading 不再有永挂路径
    this.setData({
      month: month,
      monthLabel: fmt.monthLabel(month),
      canNext: month < fmt.monthStr(),
      monthLoading: true,
      failed: false
    })
    this.load()
  },

  prevMonth() {
    this.shiftMonth(-1)
  },

  nextMonth() {
    if (!this.data.canNext) return
    this.shiftMonth(1)
  },

  onRetry() {
    this.setData({ failed: false })
    if (!this.data.hasData) this.setData({ loading: true })
    this.load(false, true)
  },

  onShareAppMessage() {
    const s = Number(this.data.streak || 0)
    return {
      title: s > 0 ? '我在九言表达训练，已经连续打卡 ' + s + ' 天' : '我在九言表达训练，已经开始打卡',
      path: '/pages/home/home'
    }
  }
})
