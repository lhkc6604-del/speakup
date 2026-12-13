/**
 * utils/session.js · 页面间上下文（内存级，不做持久化）
 * 录音文件路径、轮次 id、报告对象都放这里，避免用 URL 传大对象。
 * 例外：「进行中的点评」轮次 id 落 storage（su_pending_round）——用户等不及离开后，
 * 再练新题撞上「上一轮还在点评中」时，据此给出回到轮询页的入口。
 */
let practice = null // 当前练习上下文 { module, refId, title, body, ... }
let round = null // 当前轮次 { id, round_no, module, ref_id, status }
let draft = null // 录音结果 { segments, text, durationSec }
let report = null // 报告 { round, report }
let checkin = null // 打卡结果 { streak, total_days, moduleLabel, durationText, roundId }
let refCache = {} // 内容缓存 module:id

const PENDING_KEY = 'su_pending_round'

function setPractice(v) {
  practice = v
}
function getPractice() {
  return practice
}
function patchPractice(patch) {
  practice = Object.assign({}, practice || {}, patch || {})
  return practice
}
function clearPractice() {
  practice = null
}
function setRound(v) {
  round = v
}
function getRound() {
  return round
}
/** 轮次被作废 / 交接断裂时清掉：别让下一处拿旧轮次去提交（会跳到上一轮的旧报告） */
function clearRound() {
  round = null
}
function setDraft(v) {
  draft = v
}

/* ── 未完成练习的暂存（需求 12/T3.1 · 2026-12-13）──
 * 语义反转：以前 onUnload（含系统返回手势）直接清草稿删文件；现在改为暂存到
 * storage（进程被杀也在）。恢复入口只对同一道练习生效，恢复前逐段 fs.access 校验。
 * 暂存结构：{ module, refId, roundId, snapshot, src, segments:[路径],
 *             durationMs, hasVoice, savedAt } */
const RESUME_KEY = 'jy_resume_draft_v1'
const RESUME_TTL_MS = 24 * 3600 * 1000 // 材料快照/轮次有时效，超期视为放弃（静默清理）

function setResumeDraft(v) {
  try {
    if (v) wx.setStorageSync(RESUME_KEY, v)
  } catch (e) {
    /* storage 满等异常：暂存失败不阻断练习主流程 */
  }
}

function getResumeDraft() {
  try {
    return wx.getStorageSync(RESUME_KEY) || null
  } catch (e) {
    return null
  }
}

/** 暂存是否已过期（材料快照/轮次有时效）：过期由调用方 discard（要拿路径删文件，所以这里只判断） */
function resumeDraftExpired(v) {
  return !v || !v.savedAt || Date.now() - v.savedAt > RESUME_TTL_MS
}

function clearResumeDraft() {
  try {
    wx.removeStorageSync(RESUME_KEY)
  } catch (e) {
    /* noop */
  }
}
function getDraft() {
  return draft
}
function clearDraft() {
  draft = null
}
function setReport(v) {
  report = v
}
function getReport() {
  return report
}
function setCheckin(v) {
  checkin = v
}
function getCheckin() {
  return checkin
}
function cacheRef(key, value) {
  refCache[key] = value
}
function getCachedRef(key) {
  return refCache[key] || null
}
/** 摘掉单个缓存（自选材料打卡完成后清 story:0，别让下次误命中旧材料） */
function clearCachedRef(key) {
  delete refCache[key]
}

function setPendingRound(id) {
  try {
    wx.setStorageSync(PENDING_KEY, Number(id) || 0)
  } catch (e) {
    /* ignore */
  }
}

function getPendingRound() {
  try {
    return Number(wx.getStorageSync(PENDING_KEY)) || 0
  } catch (e) {
    return 0
  }
}

/** 只在 id 对得上时清，别误清别的页面刚记下的那一轮 */
function clearPendingRound(id) {
  if (id && Number(id) !== getPendingRound()) return
  try {
    wx.removeStorageSync(PENDING_KEY)
  } catch (e) {
    /* ignore */
  }
}

module.exports = {
  setPractice,
  getPractice,
  patchPractice,
  clearPractice,
  setRound,
  getRound,
  clearRound,
  setDraft,
  getDraft,
  clearDraft,
  setResumeDraft,
  getResumeDraft,
  resumeDraftExpired,
  clearResumeDraft,
  setReport,
  getReport,
  setCheckin,
  getCheckin,
  cacheRef,
  getCachedRef,
  clearCachedRef,
  setPendingRound,
  getPendingRound,
  clearPendingRound
}
