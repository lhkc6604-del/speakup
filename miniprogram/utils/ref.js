/**
 * utils/ref.js · 内容归一化 + 按模块拉取练习素材
 * 把服务端不同模块的字段统一成一个 practice snapshot，页面只认 snapshot。
 */
const api = require('./api')
const session = require('./session')

function parseJsonArray(value) {
  if (!value) return []
  if (Object.prototype.toString.call(value) === '[object Array]') return value
  try {
    const arr = JSON.parse(value)
    return Object.prototype.toString.call(arr) === '[object Array]' ? arr : []
  } catch (e) {
    return []
  }
}

// 2026-12-17（龙哥反馈：墨夜主题下自定义标签底色看不清字）：后台自定义底色是绝对色，
// 字色不能跟主题变量走（墨夜浅字 × 浅底 = 对比度崩）。审查轮1 P2-5：YIQ 阈值法对
// 中色调两侧对比度都可能 <4.5:1，改为 WCAG 相对亮度对比度直接取优——两个字色恒为
// 固定常量，逐底色算对比度选大者，任意色板外颜色也自洽。返回 '' 表示用主题默认字色。
var TAG_FG_DARK = '#1E3A2E'
var TAG_FG_LIGHT = '#F2F7F4'
function _relLum(c255) {
  const v = c255 / 255
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}
function _lumOf(rgb) {
  return 0.2126 * _relLum((rgb >> 16) & 255) + 0.7152 * _relLum((rgb >> 8) & 255) + 0.0722 * _relLum(rgb & 255)
}
function _contrast(a, b) {
  const hi = Math.max(a, b)
  const lo = Math.min(a, b)
  return (hi + 0.05) / (lo + 0.05)
}
var _LUM_DARK = _lumOf(0x1e3a2e)
var _LUM_LIGHT = _lumOf(0xf2f7f4)
function tagFg(color) {
  const m = /^#([0-9a-fA-F]{6})$/.exec(color || '')
  if (!m) return ''
  const L = _lumOf(parseInt(m[1], 16))
  return _contrast(L, _LUM_DARK) >= _contrast(L, _LUM_LIGHT) ? TAG_FG_DARK : TAG_FG_LIGHT
}

function normalizeTags(tags) {
  // 去重：tag 列表用 *this 当 wx:key，重复项会触发重复 key 告警
  const uniq = (arr) => arr.filter((t, i) => arr.indexOf(t) === i)
  const arr = parseJsonArray(tags)
  if (arr.length) return uniq(arr.map((t) => String(t))).slice(0, 4)
  if (typeof tags === 'string' && tags.trim()) {
    return uniq(
      tags
        .split(/[,，\s]+/)
        .filter((t) => !!t)
    ).slice(0, 4)
  }
  return []
}

function normalizeTopic(data, module) {
  return {
    module: module || 'topic',
    refId: data.id,
    title: data.title || '',
    // 后台可分别录入 title / body：准备页与录音页显示的是 body，缺省才回退 title
    body: data.body || data.title || '',
    tags: normalizeTags(data.tags),
    tagColors: data.tag_colors || [],
    hint: data.hint || '',
    refAnswer: data.ref_answer || data.refAnswer || '',
    questions: [],
    level: data.level || '初级'
  }
}

function normalizeStory(data) {
  const paragraphs = parseJsonArray(data.content)
  return {
    module: 'story',
    refId: data.id,
    title: data.title || '',
    body: data.title || '',
    paragraphs: paragraphs,
    questions: parseJsonArray(data.questions),
    hint: '',
    refAnswer: data.ref_answer || '',
    level: data.level || '入门',
    readSeconds: data.read_seconds || 120,
    // 小类目名称（2026-12-10 对齐审计：复述准备页任务卡 tag，demo 逐字如「团队协作」）
    category: data.category || '',
    // 阅读页倒计时小图标（2026-12-16：服务端上传时随机分配、后台可改；无值时阅读页兜底书本）
    emoji: data.emoji || ''
  }
}

function normalizeScene(data) {
  return {
    module: 'scene',
    refId: data.id,
    title: data.title || '',
    body: data.description || '',
    opener: data.opener || '',
    tips: parseJsonArray(data.tips),
    hint: '',
    refAnswer: data.ref_answer || '',
    questions: [],
    level: '',
    // 大类透传：prep 页「换一题」按同大类抽（PRD 2.4 第 X / 总题数也按它归池）
    category: data.category || '',
    // 小类目名称（scene_job 库）：列表行展示用，题库筛选仍用 categoryId（龙哥 PR#2 v0.2.18 重接）
    subCategory: data.sub_category || ''
  }
}

function normalize(module, data) {
  if (!data) return null
  if (module === 'story') return normalizeStory(data)
  if (module === 'scene') return normalizeScene(data)
  return normalizeTopic(data, module)
}

/**
 * 审查 F-11：自选材料轮次（ref_id=0）的 topic_snapshot 还原成练习快照。
 * 服务端快照字段：{module,title,body,custom:1,content:[段落],read_seconds}；
 * 报告页/轮询页「再练一次」时快照可能已被打卡清掉，用轮次里的快照恢复直达录音。
 */
function customFromRound(round) {
  let snap = round && round.topic_snapshot
  if (typeof snap === 'string') {
    try {
      snap = JSON.parse(snap)
    } catch (e) {
      snap = null
    }
  }
  if (!snap || typeof snap !== 'object' || !snap.custom) return null
  const title = String(snap.title || '').trim()
  const article = String(snap.body || '').trim()
  if (!title || !article) return null
  let paragraphs = parseJsonArray(snap.content).map((p) => String(p)).filter((p) => !!p)
  if (!paragraphs.length) {
    paragraphs = article
      .split(/\r\n|\r|\n/)
      .map((p) => p.trim())
      .filter((p) => !!p)
  }
  return {
    module: 'story',
    refId: 0,
    custom: true,
    title: title,
    body: '',
    article: article,
    paragraphs: paragraphs,
    questions: [],
    hint: '',
    refAnswer: '',
    level: '自选',
    readSeconds: Number(snap.read_seconds) || 60
  }
}

/**
 * 按模块 + id 取素材（带内存缓存），失败抛错由页面处理。
 * @returns {Promise<object>} snapshot
 */
function loadRef(module, refId) {
  const id = Number(refId)
  const key = module + ':' + id
  const cached = session.getCachedRef(key)
  if (cached) return Promise.resolve(cached)

  if (module === 'story') {
    return api.story(id).then((data) => {
      const snap = normalize('story', data)
      if (snap) session.cacheRef(key, snap)
      return snap
    })
  }
  if (module === 'scene') {
    return api.scenes().then((list) => {
      let found = null
      for (let i = 0; i < list.length; i++) {
        if (Number(list[i].id) === id) {
          found = list[i]
          break
        }
      }
      const snap = normalize('scene', found)
      if (snap) session.cacheRef(key, snap)
      return snap
    })
  }
  return api.topic(id).then((data) => {
    const snap = normalize(module, data)
    if (snap) session.cacheRef(key, snap)
    return snap
  })
}

module.exports = {
  normalize: normalize,
  loadRef: loadRef,
  parseJsonArray: parseJsonArray,
  normalizeTags: normalizeTags,
  tagFg: tagFg,
  customFromRound: customFromRound
}
