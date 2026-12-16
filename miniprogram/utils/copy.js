/** utils/copy.js · 模块元信息与页面文案（纯展示层，不含业务数据） */

const config = require('./config')

const MODULE_META = {
  story: {
    key: 'story',
    label: '复述总结',
    homeDesc: '提炼内容转化为\n自身表述',
    trainDesc: '理解故事，练习语言组织和连贯表达',
    icon: 'book',
    tint: 'tint-1',
    route: '/pages/stories/stories'
  },
  topic: {
    key: 'topic',
    label: '随机话题', // 2026-12-07 拍板：「自由论述」改名「随机话题」
    homeDesc: '选定话题自主表达\n限时口述',
    trainDesc: '面对一个新话题，独立组织语言',
    icon: 'chat-pen',
    tint: 'tint-2',
    route: '/pages/topic-detail/topic-detail'
  },
  scene: {
    key: 'scene',
    label: '场景模拟',
    homeDesc: '六大类实战场景 · 对方先开口，你来回应',
    trainDesc: '六大类实战场景 · 对方先开口，你来回应',
    icon: 'people-chat',
    tint: 'tint-4',
    route: '/pages/scenes/scenes'
  }
}

// 录音/准备页顶部 hero 文案（按模块切换，对标截图）
const HERO_COPY = {
  topic: {
    overline: '随机话题',
    title: '针对这个话题，说出你的想法',
    sub: '5—10 秒内开口，持续表达，不追求完美'
  },
  story: {
    overline: '复述总结',
    title: '用自己的话，把内容讲完整',
    sub: '说清冲突、行动和结局'
  },
  scene: {
    overline: '场景模拟',
    title: '对方先开口，你来接话',
    sub: '先接住话，再说清自己的立场'
  }
}

// 场景模拟六模块逐字文案（2026-12-10 对齐审计：demo bank 每模块 line1/line2 + sceneHero + guidance + speaker）
// hooks = 首页场景卡两行痛点文案；hero = 题库页深绿大卡标题/副标题；
// guidance = 题目详情页灰字回应建议；speaker = 「对方开场」卡的说话人标签。
const SCENE_COPY = {
  求职面试: {
    key: 'interview',
    hooks: '简历看着亮眼\n一问就卡壳',
    heroTitle: '从容回应面试提问',
    heroSub: '抓住经历重点，清楚表达岗位匹配',
    guidance: '建议回应 30 秒至 3 分钟，讲清一个具体例子。',
    speaker: '面试官问'
  },
  职场沟通: {
    key: 'work',
    hooks: '一汇报就乱\n一被追问就结巴',
    heroTitle: '把工作沟通讲清楚',
    heroSub: '汇报进展、回应追问，表达更有条理',
    guidance: '用一次清楚的回应交代重点、影响和下一步。',
    // 龙哥 2026-12-11：职场沟通说话人「同事问」→「对方问」（场景不只同事场景）
    speaker: '对方问'
  },
  公开表达: {
    key: 'public',
    hooks: '台下侃侃而谈\n上台就结巴发抖',
    heroTitle: '站上台，也能讲明白',
    heroSub: '组织观点和事例，练习公开表达',
    guidance: '说明场合，再用开头、正文和收尾组织发言。',
    speaker: '现场要求'
  },
  日常聊天: {
    key: 'chat',
    hooks: '脑子千言万语\n嘴上接不上话',
    heroTitle: '自然接话，聊得更顺畅',
    heroSub: '从日常场景开始，练习清楚回应',
    guidance: '自然地回一句就可以继续，录音最长 3 分钟。',
    // 龙哥 PR#2 对齐说话人标签：日常聊天也走「对方问」（v0.2.18 重接；冲突处理保持「对方说」）
    speaker: '对方问'
  },
  商务对接: {
    key: 'business',
    hooks: '前期聊得不错\n最后很难成交',
    heroTitle: '把合作意图说清楚',
    heroSub: '把握需求和重点，推进有效沟通',
    guidance: '先确认对方的诉求，再给出方案和下一步。',
    speaker: '合作方问'
  },
  冲突处理: {
    key: 'conflict',
    hooks: '明明占着道理\n一争辩就慌乱',
    heroTitle: '稳住情绪，讲清诉求',
    heroSub: '面对分歧，练习有边界地回应',
    guidance: '先确认事实和感受，讲清立场与下一步。',
    speaker: '对方说'
  }
}

// 场景题库 hero 兜底（大类没配文案时）
const SCENE_HERO_FALLBACK = { title: '练习真实场景中的表达', sub: '挑一道题，练习清楚回应' }

// ── 批B（2026-12-16）：界面文案后台可编辑 ──
// 真相源 = 本文件内置默认（离线兜底）；服务端 settings.ui_copy 的 override 在
// 启动时经 applyUICopy() 深合并进下面的导出对象（mutate），已加载页面通过
// onChange() 订阅刷新。后台留空的键不进 override，回落这里。
// GATE_COPY：兑换码弹卡文案（home.wxml gsheet 绑定，后台「界面文案·激活码弹卡」组）
const GATE_COPY = {
  title: '开通会员',
  perks: ['海量表达题库，持续更新', 'AI 深度点评，找到表达不足', '真实场景模拟，提升临场表达能力'],
  codeLabel: '输入兑换码，开通会员或领取体验课',
  cta: '兑换'
}

// HOME_COPY：首页大卡角标等零散文案
const HOME_COPY = {
  heroChip: '今日推荐',
  reviewChip: '回看'
}

// ABOUT_COPY：「我的」页页脚「关于九言」弹窗文案（2026-12-16 卡片退役收进页脚小字）。
// 正文默认取 config.ABOUT_TEXT（离线兜底真相源）；后台「界面文案·关于九言」组
// about.{title,body} 可覆盖，applyUICopy 灌入，弹窗每次打开时现读现用。
const ABOUT_COPY = {
  title: '关于九言',
  body: config.ABOUT_TEXT
}

// applyUICopy 把后台 override JSON 灌进上面各常量（原地 mutate，页面持有的引用即生效）。
// JSON 键名（snake_case，与后台表单一致）→ copy 内部键名（camelCase）映射在此收口：
//   gate.{title,perk1..3,code_label,cta} → GATE_COPY
//   about.{title,body} → ABOUT_COPY（「我的」页页脚「关于九言」弹窗）
//   home.hero_chip / home.modules.<mod>.{label,home_desc,train_desc} → HOME_COPY / MODULE_META
//   hero.<mod>.{overline,title,sub} → HERO_COPY
//   scenes.<中文名>.{hooks,hero_title,hero_sub,guidance,speaker} → SCENE_COPY
// 被覆盖的 MODULE_META 条目打 overridden 标记：首页卡名优先用覆盖值（服务端 title 让位）。
const listeners = []

function onChange(fn) {
  if (typeof fn === 'function') listeners.push(fn)
}

function offChange(fn) {
  const i = listeners.indexOf(fn)
  if (i >= 0) listeners.splice(i, 1)
}

function notify() {
  listeners.forEach((fn) => {
    try { fn() } catch (e) { /* 单个页面刷新失败不影响其它 */ }
  })
}

function setStr(obj, key, v) {
  if (typeof v === 'string' && v) obj[key] = v
}

function applyUICopy(ov) {
  if (!ov || typeof ov !== 'object') return
  const gate = ov.gate || {}
  setStr(GATE_COPY, 'title', gate.title)
  setStr(GATE_COPY, 'codeLabel', gate.code_label)
  setStr(GATE_COPY, 'cta', gate.cta)
  const perks = GATE_COPY.perks.slice()
  let perkChanged = false
  ;['perk1', 'perk2', 'perk3'].forEach((k, i) => {
    if (typeof gate[k] === 'string' && gate[k]) { perks[i] = gate[k]; perkChanged = true }
  })
  if (perkChanged) GATE_COPY.perks = perks
  const about = ov.about || {}
  setStr(ABOUT_COPY, 'title', about.title)
  setStr(ABOUT_COPY, 'body', about.body)
  const home = ov.home || {}
  setStr(HOME_COPY, 'heroChip', home.hero_chip)
  const mods = home.modules || {}
  Object.keys(MODULE_META).forEach((mod) => {
    const m = mods[mod]
    if (!m || typeof m !== 'object') return
    const meta = MODULE_META[mod]
    setStr(meta, 'label', m.label)
    setStr(meta, 'homeDesc', m.home_desc)
    setStr(meta, 'trainDesc', m.train_desc)
    if (m.label || m.home_desc || m.train_desc) meta.overridden = true
  })
  const heroOv = ov.hero || {}
  Object.keys(HERO_COPY).forEach((mod) => {
    const h = heroOv[mod]
    if (!h || typeof h !== 'object') return
    setStr(HERO_COPY[mod], 'overline', h.overline)
    setStr(HERO_COPY[mod], 'title', h.title)
    setStr(HERO_COPY[mod], 'sub', h.sub)
  })
  const scenes = ov.scenes || {}
  Object.keys(SCENE_COPY).forEach((name) => {
    const s = scenes[name]
    if (!s || typeof s !== 'object') return
    setStr(SCENE_COPY[name], 'hooks', s.hooks)
    setStr(SCENE_COPY[name], 'heroTitle', s.hero_title)
    setStr(SCENE_COPY[name], 'heroSub', s.hero_sub)
    setStr(SCENE_COPY[name], 'guidance', s.guidance)
    setStr(SCENE_COPY[name], 'speaker', s.speaker)
  })
  notify()
}

// 复述·独立准备页已删除（龙哥需求 6，2026-12-10）：阅读页读后直达录音，此组常量退役

// 准备页「脑袋空白时的展开方向」
const PREP_DIRECTIONS = [
  '我怎么理解这个话题',
  '为什么会有这样的情况',
  '可以怎么办',
  '给我的感受是什么'
]

const PREP_TIPS = {
  topic: '先抓一个关键词，围绕它向外展开，不要求一次想完整。',
  scene: '先接住对方的话，再表达自己的立场；先说完整，再讲清楚。'
}

// 次数规则文案（PRD §4；2026-12-07 拍板：独立试听页退役，回听并入报告页）
const QUOTA_RULES = [
  '录音 / 重录：完全免费',
  '提交 AI 点评：消耗 1 次',
  '免费次数：共 1 次（一次性，不按天重置，总数可在后台配置）',
  '会员：每天 10 次，每天 0 点重置',
  '点评失败：次数自动归还'
]

const QUOTA_SHORT =
  '每位新用户有 1 次免费 AI 点评（三个模块共用）。重录不消耗次数；AI 点评失败会自动归还次数。会员有效期内不消耗免费次数。'

const REMIND_TIP = '微信一次性订阅：授权一次发一条，练完会再问你一次'

module.exports = {
  MODULE_META,
  HERO_COPY,
  SCENE_COPY,
  SCENE_HERO_FALLBACK,
  PREP_DIRECTIONS,
  PREP_TIPS,
  QUOTA_RULES,
  QUOTA_SHORT,
  REMIND_TIP,
  GATE_COPY,
  HOME_COPY,
  ABOUT_COPY,
  applyUICopy,
  onChange,
  offChange
}
