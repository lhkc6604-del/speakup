/**
 * pages/scenes · 场景题库（批1 UI 改造，2026-12-08 PRD v2）
 * 数据：GET /v1/scenes → [{id,title,description,opener,tips[],category,category_id,sub_category}]
 *       （PR#2 后：category=板块名，category_id=scene_job 小类目 id，sub_category=小类目名）
 *       GET /v1/growth/practiced?module=scene → ref_ids（已练判定 = 完成点评，需求 15/T3.3 ·
 *       2026-12-13：reviewed 即算不要求打卡；打卡口径继续供日历，见 growthCheckins）；
 *       reviewd 未打卡不算，见 growth/history 并存口径）
 * 版式（批1）：去掉重复计数行（总题数 / 已练 n），筛选条改三档「全部/未练/已练」单行盟片，
 * 搜索框输入即过滤可清空，题卡左对齐、无序号方块，跨大类时附小类目盟片。
 * 入口：首页场景卡 ?cat=大类名（demo 对应单场景题库）；无参兜底全量。
 * 点行 → prep 页（PRD 2.4 详情页：第 X/总题数、对方开场绿卡、换一题、开始回应）。
 */
const api = require('../../utils/api')
const session = require('../../utils/session')
const refUtil = require('../../utils/ref')
const nav = require('../../utils/nav')
const copy = require('../../utils/copy')
const theme = require('../../utils/theme')
const icons = require('../../utils/icons')

/**
 * 「已练」集合（完成打卡口径）。
 * TODO(批2): 已练状态将由「完成打卡成功」的 committed 轮次接口下发；
 * 批1 由 /v1/growth/practiced?module=scene 的 ref_ids 支撑（load / onShow 刷新；2026-12-13
 * 前走 checkins 打卡口径，T3.3 起 reviewed 即算已练）。
 * 未拿到数据时（_doneLoaded=false）「未练 / 已练」退化为不过滤，避免把空集合当成「一题没练」。
 */
const practicedSet = new Set()
// 需求 11（2026-12-13）：题库分批渲染，每批 20 条
const PAGE = 20

// 需求 8（2026-12-15）：题库 hero 装饰星芒（✳ 字形换 SVG，描边随主题 --on-block 口径）
function decoStar() {
  return icons.decoStar('onBlock', theme.canvasColors(theme.current()))
}

Page({
  data: {
    themeCls: '', // 主题类（竹青/墨夜/日光白）· 首帧快照，避免闪白闪黑
    decoStar: '', // 需求 8（2026-12-15）：hero 装饰星芒（SVG data URI，onLoad/onShow 按主题注入）
    loading: true,
    failed: false,
    catLabel: '场景模拟',
    total: 0,
    doneCount: 0,
    status: 'all', // all | undone | done
    // 需求 01（2026-12-13）：搜索框已删，query/关键词过滤随之移除（复述总结的搜索保留）
    showCat: false, // 未按大类进来（全量列表）时，题卡上附小类目盟片
    // 大类盟片（scene 库，按板块名过滤）+ 小类目盟片（scene_job 库，按 category_id 过滤）；服务端已滤空类目
    rootCats: [],
    rootId: 0, // 0=全部大类（仅用于胶囊高亮，过滤按 rootName）
    rootName: '', // 大类名，按 scenes.category 匹配；categoryId 是 scene_job 小类目，不能拿来过滤板块（龙哥 PR#2 v0.2.18 重接）
    subCats: [],
    subId: 0, // 0=全部小类目
    subName: '', // 选中小类目名（v0.2.57 兜底：过滤按名称，兼容旧版 categoryId 归一化）
    list: [],
    shown: [],
    // 2026-12-10 对齐审计：题库页深绿 hero 大卡（demo sceneHero 逐字：overline/title/sub + 题库数量/表达建议）
    hero: { overline: '场景模拟', title: '练习真实场景中的表达', sub: '挑一道题，练习清楚回应', count: 0, advice: '30–90 秒' },
    // 需求 11（2026-12-13）：题库分批渲染——首批 20 条，触底每批 +20，末批取剩余项
    shownTotal: 0,
    hasMore: false
  },

  onLoad(options) {
    this._unloaded = false
    let cat = ''
    try {
      cat = decodeURIComponent((options && options.cat) || '')
    } catch (e) {
      // 类目名里有未转义的 % 时 decodeURIComponent 会抛 URIError：原样使用即可
      cat = String((options && options.cat) || '')
    }
    const catLabel = cat || '场景模拟'
    this.setData({
      catLabel: catLabel,
      showCat: !cat,
      decoStar: decoStar()
    })
    wx.setNavigationBarTitle({ title: cat ? catLabel + ' · 题库' : '场景模拟' })
    this.load()
  },

  onShow() {
    theme.apply(this) // 主题同步：切换主题后回页即时生效
    this.setData({ decoStar: decoStar() }) // 需求 8：星芒描边随主题换挡
    // 从准备 / 录音页练完回来：「已练」标记和计数要刷新（题库本身走缓存，只重拉记录）
    // 首载还没就绪时不重拉：applyDone 会落在未就绪的 this.all 上，标记丢到下次 onShow 才恢复
    if (this._shownOnce && this.all) this.refreshDone()
    this._shownOnce = true
  },

  refreshDone() {
    const that = this
    api
      .growthPracticed('scene', { fresh: true })
      .then((res) => {
        if (that._unloaded) return
        that.applyDone((res && res.ref_ids) || [])
      })
      .catch(() => {})
  },

  onUnload() {
    this._unloaded = true
  },

  /** refIds = 打卡过的场景 id 集合（「已练」= 完成打卡）：据此标出练过的场景 */
  applyDone(refIds) {
    this._doneLoaded = true
    practicedSet.clear()
    for (let i = 0; i < refIds.length; i++) practicedSet.add(String(refIds[i]))
    this.all = (this.all || []).map((s) => Object.assign({}, s, { done: practicedSet.has(String(s.id)) }))
    this.setData({ doneCount: this.all.filter((x) => x.done).length })
    this.apply()
  },

  load() {
    const that = this
    // 新实例/重试：先清掉上一份已练集合，等 practiced 回来再填（未回来前 status 过滤不过滤）
    practicedSet.clear()
    this._doneLoaded = false
    this.setData({ loading: true, failed: false })
    api
      // 先确保有登录态再发请求：冷启动无 token 时省掉一轮「401 → 重登 → 重放」
      .ensureLogin()
      .catch(() => {})
      .then(() =>
        Promise.all([
          api.scenes().catch(() => null),
          api.growthPracticed('scene').catch(() => null),
          api.categories('scene').catch(() => null)
        ])
      )
      .then((res) => {
      if (that._unloaded) return
      const raw = res[0]
      if (!raw) {
        that.setData({ loading: false, failed: true })
        return
      }
      const cat = that.data.catLabel
      const rootCats = (res[2] && res[2].categories) || []
      // 入口大类：带参进来时按名称选中（找到 id 才拉子类目）；全量入口默认「全部」
      let rootId = 0
      let rootName = ''
      if (cat !== '场景模拟') {
        const hit = rootCats.find((c) => c.name === cat)
        rootName = cat
        if (hit) rootId = hit.id
      }
      const pool = cat === '场景模拟' ? raw : raw.filter((s) => (s.category || '') === cat)
      // 后端 handleCheckins 返回 key 为 ref_ids（打卡口径，非 history 的 reviewed 记录）
      const records = (res[1] && res[1].ref_ids) || []
      const list = []
      const rawById = {}
      for (let i = 0; i < pool.length; i++) {
        const s = pool[i]
        const tips = Array.isArray(s.tips) ? s.tips : []
        // 题卡小字：场景描述（description），格式同复述总结——标题下一行简述；
        // 空描述回退到首个提示要点，不再显示开场白（opener）
        const description = String(s.description || '').replace(/<[^>]+>/g, '').trim()
        const preview = description && description !== s.title ? description : (tips[0] || '')
        rawById[s.id] = s
        list.push({
          id: s.id,
          no: i + 1, // demo 题行序号方块：题库内序号（过滤/搜索保持原序号）
          title: s.title || '',
          preview: preview,
          category: s.category || '',
          categoryId: s.category_id || 0, // scene_job 小类目 id，按它过滤小类目胶囊
          subCategoryId: s.sub_category_id || 0,
          subCategory: s.sub_category || '',
          done: false
        })
      }
      that.rawById = rawById
      that.all = list
      const heroMeta = copy.SCENE_COPY[cat] || {}
      const heroFallback = copy.SCENE_HERO_FALLBACK
      // 「全部」视角不重复拼大类名（场景模拟 · 场景模拟 → 场景模拟）
      const heroOverline = cat === '场景模拟' ? '场景模拟' : '场景模拟 · ' + cat
      that.setData({
        loading: false,
        failed: false,
        total: list.length,
        rootCats: rootCats,
        rootId: rootId,
        rootName: rootName,
        hero: {
          overline: heroOverline,
          title: heroMeta.heroTitle || heroFallback.title,
          sub: heroMeta.heroSub || heroFallback.sub,
          count: list.length,
          advice: '30–90 秒'
        }
      })
      that.loadJobCats()
      that.applyDone(records)
    }).catch(() => {
      if (!that._unloaded) that.setData({ loading: false, failed: true })
    })
  },

  /** 场景板块独立小类目：与后台「小类目」下拉同源，按 board(=板块名) 隔离，按 scenes.category_id 过滤 */
  loadJobCats() {
    const that = this
    if (this._unloaded) return
    const SCENE_BOARDS = ['求职面试', '职场沟通', '公开表达', '日常聊天', '商务对接', '冲突处理']
    const cat = that.data.catLabel
    const board = SCENE_BOARDS.indexOf(cat) >= 0 ? cat : ''
    api
      .categories('scene_job', null, null, board)
      .then((res) => {
        if (that._unloaded) return
        that.setData({ subCats: (res && res.categories) || [], subId: 0, subName: '' })
      })
      .catch(() => {
        if (!that._unloaded) that.setData({ subCats: [], subId: 0, subName: '' })
      })
  },

  /** 点大类盟片：全量入口切换大类；带参入口（catLabel 已定）忽略 */
  tapRootCat(e) {
    if (!this.data.showCat) return
    const id = Number(e.currentTarget.dataset.id) || 0
    if (id === this.data.rootId) return
    const hit = (this.data.rootCats || []).find((c) => c.id === id)
    const rootName = id ? (hit && hit.name) || '' : ''
    // 【轮2时序 P1】去掉 setData 回调依赖（部分环境不触发）：同步直调，
    // this.data 已随 setData 同步更新，apply 读到的是新筛选值
    this.setData({ rootId: id, rootName: rootName, subCats: [], subId: 0, subName: '' })
    this.loadJobCats()
    this.apply()
  },

  /** 点子类目盟片：切换小类目过滤 */
  tapSubCat(e) {
    const id = Number(e.currentTarget.dataset.id) || 0
    if (id === this.data.subId) return
    const hit = (this.data.subCats || []).find((c) => Number(c.id) === id)
    this.setData({ subId: id, subName: id ? (hit && hit.name) || '' : '' }) // 【轮2时序 P1】去回调依赖
    this.apply()
  },

  /** 状态 × 小类目组合过滤（内存过滤：场景/题池本来就是全量下发）。
   * 需求 01：搜索关键词维度已删；需求 05（2026-12-15）：随机一题已删，
   * _matched 仍保留（分批渲染窗口的匹配全集），列表只渲染分批窗口。 */
  apply() {
    const status = this.data.status
    const doneReady = Boolean(this._doneLoaded)
    const rootName = this.data.rootName
    let matched = this.all || []
    // 未练/已练依赖已练集合：集合还没下发（_doneLoaded=false）时不过滤，行为等同「全部」
    if (doneReady && status === 'done') matched = matched.filter((s) => practicedSet.has(String(s.id)))
    if (doneReady && status === 'undone') matched = matched.filter((s) => !practicedSet.has(String(s.id)))
    if (rootName) matched = matched.filter((s) => s.category === rootName)
    // 【v0.2.57 兜底】按名称过滤：后端已把旧版 categoryId 归一化到主副本 id，
    // 新版按名称匹配不受副本 id 影响（rootName 已先限定板块，跨板块同名不串）
    const subName = this.data.subName
    if (subName) matched = matched.filter((s) => s.subCategory === subName)
    this._matched = matched
    this._renderBatch(1)
  },

  /** 分批渲染窗口（需求 11）：batch 批 × PAGE 条，末批取剩余项；筛选切换从首批重载 */
  _renderBatch(batch) {
    const matched = this._matched || []
    // 序号按「当前筛选结果」重新从 1 编号：点任意小类目/状态/搜索后都是独立的 1,2,3...，
    // 不沿用后台全局 sort 序号（避免用户看到 3、7、12 这种跳号影响感官）。题目先后仍按后台顺序。
    const rows = matched.slice(0, batch * PAGE).map((s, idx) => ({
      id: s.id,
      no: idx + 1,
      title: s.title,
      preview: s.preview,
      category: s.category,
      subCategory: s.subCategory,
      done: s.done
    }))
    this.setData({
      shown: rows,
      shownTotal: matched.length,
      hasMore: matched.length > rows.length
    })
  },

  /** 触底加载下一批（需求 11）：加载期间防重复追加（_batching 闸） */
  onReachBottom() {
    if (!this.data.hasMore || this._batching) return
    this._batching = true
    const next = Math.floor(this.data.shown.length / PAGE) + 1
    this._renderBatch(next)
    this._batching = false
  },

  tapStatus(e) {
    const status = e.currentTarget.dataset.status || 'all'
    if (status === this.data.status) return
    this.setData({ status: status }) // 【轮2时序 P1】去回调依赖
    this.apply()
  },

  // 无结果页的「清除筛选」：状态、小类目、大类一起清（审查 F-33/F-51）
  onClearFilter() {
    this.setData({ status: 'all', subId: 0, subName: '', rootId: 0, rootName: '' }) // 【轮2时序 P1】去回调依赖
    this.apply()
  },

  goScene(id) {
    if (this._navigating) return
    const raw = (this.rawById || {})[id]
    if (!raw) {
      wx.showToast({ title: '没找到这个场景，请刷新后重试', icon: 'none' })
      return
    }
    this._navigating = true
    const snap = refUtil.normalize('scene', raw)
    session.setPractice(snap)
    session.cacheRef('scene:' + raw.id, snap)
    nav.push('/pages/prep/prep?module=scene&ref_id=' + raw.id, () => {
      this._navigating = false
    })
  },

  tapScene(e) {
    this.goScene(e.currentTarget.dataset.id)
  },

  onRetry() {
    this.load()
  }
})
