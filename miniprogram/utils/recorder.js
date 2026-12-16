/**
 * utils/recorder.js · 分段录音（原生 RecorderManager，单例）
 *
 * 2026-12-05 录音方案切换：从「微信同声传译插件」切到原生 wx.getRecorderManager()。
 * 识别改由服务端完成——finish 允许空 transcript，review 时服务端 ASR 自动转写再点评
 * （见 server/internal/api/practice.go transcribeRound，2026-12-03 批次C 已就绪）。
 * 插件降级为可选增强：将来要恢复「边说边出字」，把 app.json plugins 块加回 +
 * 本文件 getManager() 换回 requirePlugin('WechatSI') 即可，分段框架不变。
 * 对外接口与返回结构不变：{ segments, text, durationSec, durationMs, hasAudio }，text 恒为 ''。
 *
 * 不可改的红线（沿用原设计）：
 * 1. 单段 60s 上限：start({ duration: 60000, format: 'pcm' })；onStop 里立刻把裸 PCM
 *    加 44B WAV 头写到 USER_DATA_PATH（temp 会被系统清），随后自动 start 下一段 →
 *    分段循环，最多 3 段（3 分钟）。需求 13/T3.2（2026-12-13）：mp3→pcm 切换是为了
 *    onFrameRecorded 拿到真实 Int16 PCM 帧算响度（mp3 帧是压缩字节拿不到响度）；
 *    每段独立加 WAV 头，服务端 wav.Seconds 按头解析时长（practice.go 双容器识别）。
 * 2. onStop 用 segStopped 布尔位防 iOS 双触发写成两段。
 * 3. onError 不能只 toast：保住已录的段，允许续段，连续两次报错才收尾。
 * 4. 全系统只此一个 recorder：RecorderManager 是全局单例（wx.getRecorderManager()
 *    返回同一实例），绝不要再造第二个录音实现。
 *
 * 用法：
 *   const recorder = require('../../utils/recorder')
 *   recorder.init({ onUpdate, onError, onEnd })
 *   recorder.start()
 *   recorder.stop().then(result => ...)   // result: { segments, text, durationSec, durationMs }
 *   recorder.cancel().then(() => recorder.start())   // 重录：等原生停稳再开新的一段
 *   recorder.removeFiles(paths)           // 上传成功 / 放弃草稿后清本地文件
 */
const SEGMENT_MS = 60000 // 单段上限（RecorderManager duration 最大 60000ms）
const MAX_SEGMENTS = 3 // 60s * 3 = 3 分钟
const MAX_TOTAL_MS = 180000
const SEGMENT_GAP_MS = 260 // 续段之间留一点喘息，避免 start 太急
const PERSIST_WAIT_MS = 2000 // 落盘兜底：readFile/writeFile 迟迟不回调也要把结果交出去
const CANCEL_WAIT_MS = 1500 // cancel 后等原生 onStop 的上限（与 stop() 兜底同量级）

/* ── 需求 13/T3.2：真实音量与有效性（pcm 帧响度）── */
// 说话判定门限（Int16 RMS）：≈ -36dBFS，轻噪/空调底噪在 100 以下，正常说话 1000+。
// 不做自适应底噪校准：分段场景 60s 内底噪漂移有限，固定门限+滞回（持续静音才提示）更稳。
const SPEECH_RMS = 500
// 波形满格基准（RMS 4000 ≈ 较响说话 → level 1）
const LEVEL_FULL_SCALE = 4000
// RMS 步进采样：帧最长 60s×32B/ms≈1.9M 样本，全量平方和会卡低端机，1/4 步进精度足够
const RMS_STEP = 4
// 持续静音提示阈值：连续 3s 没检测到说话声才提示（防正常停顿闪提示）
const SILENT_HINT_MS = 3000

// 44B 标准 PCM WAV 头（16kHz/16bit/mono）：头里 data size 按实际字节数写
function wavHeader(dataSize) {
  const buf = new ArrayBuffer(44)
  const v = new DataView(buf)
  const wstr = (off, str) => { for (let i = 0; i < str.length; i++) v.setUint8(off + i, str.charCodeAt(i)) }
  wstr(0, 'RIFF'); v.setUint32(4, 36 + dataSize, true); wstr(8, 'WAVE')
  wstr(12, 'fmt '); v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)          // audioFormat = PCM
  v.setUint16(22, 1, true)          // mono
  v.setUint32(24, 16000, true)      // sampleRate
  v.setUint32(28, 32000, true)      // byteRate = 16000 * 2
  v.setUint16(32, 2, true)          // blockAlign
  v.setUint16(34, 16, true)         // bits
  wstr(36, 'data'); v.setUint32(40, dataSize, true)
  return new Uint8Array(buf)
}

function concatBytes(head, body) {
  const out = new Uint8Array(head.length + body.byteLength)
  out.set(head, 0)
  out.set(new Uint8Array(body), head.length)
  return out
}

/** 裸 PCM temp → 带 44B WAV 头的持久 wav（USER_DATA_PATH 文件常驻，删除走 removeFiles 的 unlink 分支）。
 *  落盘失败 resolve ''：调用方保留 temp 路径兜底（服务端解析失败会 422，用户可重试，不吞盘） */
function persistPcmAsWav(tempFilePath) {
  return new Promise((resolve) => {
    let fs
    try {
      fs = wx.getFileSystemManager()
    } catch (e) {
      resolve('')
      return
    }
    fs.readFile({
      filePath: tempFilePath,
      success: (r) => {
        try {
          const out = concatBytes(wavHeader(r.data.byteLength), r.data)
          const dst = wx.env.USER_DATA_PATH + '/rec_' + Date.now() + '_' + Math.floor(Math.random() * 1000) + '.wav'
          fs.writeFile({
            filePath: dst,
            data: out.buffer,
            success: () => resolve(dst),
            fail: () => resolve('')
          })
        } catch (e) {
          resolve('')
        }
      },
      fail: () => resolve('')
    })
  })
}

let handlers = { onUpdate: null, onError: null, onEnd: null, onFrame: null }
let st = freshState()
let lastResult = null
let pendingResolve = null
let cancelWaiters = []
// 没等到原生回调就超时放行的那一次 stop：在 orphanUntil 之前到的 onStop 都先当成它的迟到回调
// （否则会被算成新录音第一段的停止）。给个保质期，原生真不回调时别一直误伤后面的录音。
let orphanUntil = 0
const ORPHAN_TTL_MS = 5000

function freshState() {
  return {
    recording: false,
    segStopped: true, // 当前段是否已经收尾（防双触发）
    stopRequested: false, // 用户/页面主动结束
    ended: false,
    segments: [], // { tempFilePath, text, durationSec }
    segStart: 0,
    totalMs: 0,
    shownMs: 0, // 已回显过的最大时长（计时只增不减）
    ticker: null,
    consecutiveErrors: 0,
    pendingPersist: [], // 未完成的落盘任务
    // 响度统计（T3.2）：everLoud=整场至少一帧超过说话门限；frameCount=0 表示平台没给帧
    // （假录音器/不支持 onFrameRecorded 的环境）→ hasVoice=null 放行，不拦截提交
    everLoud: false,
    frameCount: 0,
    silentSince: 0
  }
}

function noop() {}

/* ---------------- 原生 RecorderManager ---------------- */

/**
 * 回调绑定。原生 RecorderManager 的官方写法是注册方法 manager.onStop(cb)（回调存进内部回调表）；
 * 旧代码沿用了插件时代的属性赋值 manager.onStop = fn —— 那等于把注册方法覆盖成一个普通函数，
 * 原生侧根本不会调它（表现：点停止后永远收不到 onStop，只能等 1.5s 兜底，提示「没有录到音频」）。
 * 两种实现都兼容：属性是「不是我们自己挂上去的函数」就按注册方法调用；否则（纯属性分发的 manager）
 * 才赋值。
 */
function bindHandler(m, name, fn) {
  fn.__suHandler = true
  const orig = m[name]
  if (typeof orig === 'function' && !orig.__suHandler) {
    orig.call(m, fn)
    return
  }
  m[name] = fn
}

function getManager() {
  // 每次都取：wx.getRecorderManager() 返回的是全局单例，不缓存——自动化测试才能在中途换成假的录音器
  // 「已注册」标记挂实例不挂模块：真机单例恒定 → 仍只注册一次（不会重复挂回调）；
  // 测试中途换成假录音器 → 新实例没有标记 → 自动把回调注册到新实例上（模块级 bound 的旧写法
  // 会让装晚了的 fake 永远收不到 onStop/onFrame，录音链路测试全断，2026-12-11 墨菲 M20-M32 实证）
  const m = wx.getRecorderManager()
  if (m.__suRecBound) return m
  m.__suRecBound = true
  bindHandler(m, 'onStop', onStop)
  bindHandler(m, 'onError', onError)
  bindHandler(m, 'onFrameRecorded', onFrame)
  return m
}

/* ---------------- 帧心跳（录音波形的真实数据源） ---------------- */

// pcm 下 onFrameRecorded 按 Int16 PCM 帧到达（res.frameBuffer）：实算 RMS 响度，
// 波形高度/静音提示/全程静音判定共用一份数据。节流 ~120ms 是因为 200ms 的计时
// ticker 之外没必要按帧频 setData。
const FRAME_TICK_MS = 120
let lastFrameAt = 0

function onFrame(res) {
  if (!st.recording || st.ended) return
  const now = Date.now()
  // 每帧都算响度（不受节流限制：静音判定不能漏帧）
  const frameBuf = res && res.frameBuffer
  let level = -1 // -1 = 本帧没有 PCM 数据（旧回调形态/fake manager）
  if (frameBuf && frameBuf.byteLength) {
    try {
      const arr = new Int16Array(frameBuf)
      // frameCount 只在解析成功后自增（对抗审查 P1-6）：畸形帧不计入，避免
      // 「有帧但全部解析失败」被误判成全程静音（hasVoice=false）而锁死用户
      st.frameCount += 1
      let sum = 0
      let n = 0
      for (let i = 0; i < arr.length; i += RMS_STEP) {
        sum += arr[i] * arr[i]
        n++
      }
      const rms = n ? Math.sqrt(sum / n) : 0
      if (rms >= SPEECH_RMS) {
        st.everLoud = true
        st.silentSince = 0
      } else if (!st.silentSince) {
        st.silentSince = now
      }
      if (level < 0 || rms / LEVEL_FULL_SCALE > level) level = Math.min(1, rms / LEVEL_FULL_SCALE)
    } catch (e) {
      /* frameBuffer 形态异常（奇数字节/非 ArrayBuffer）：不计帧，hasVoice 落 null 放行 */
    }
  }
  if (now - lastFrameAt < FRAME_TICK_MS) return
  lastFrameAt = now
  if (handlers.onFrame) {
    handlers.onFrame({
      level: level,
      everLoud: st.everLoud,
      // 持续静音：从未检测到说话声且已静默 ≥3s（正常说 half 句的停顿不会触发）
      silent: st.frameCount > 0 && !st.everLoud && !!st.silentSince && now - st.silentSince >= SILENT_HINT_MS
    })
  }
}

/* ---------------- 时长/结果 ---------------- */

function elapsedMs() {
  const live = st.recording && !st.segStopped ? Date.now() - st.segStart : 0
  const ms = Math.min(st.totalMs + live, MAX_TOTAL_MS)
  // 只增不减：段边界上真实时长（res.duration）比墙钟估算略小，直接回显会看到计时往回跳
  if (ms >= st.shownMs) st.shownMs = ms
  return st.shownMs
}

function buildResult() {
  const parts = []
  for (let i = 0; i < st.segments.length; i++) parts.push(st.segments[i].text || '')
  return {
    segments: st.segments.slice(),
    text: parts.join('').trim(),
    durationSec: Math.round(elapsedMs() / 1000),
    durationMs: elapsedMs(),
    hasAudio: st.segments.some((s) => !!s.tempFilePath),
    // 有效性（T3.2）：true=检测到说话声 / false=全程静音（可拦截）/ null=平台没给帧，放行
    hasVoice: st.frameCount > 0 ? st.everLoud : null
  }
}

function emitUpdate(final) {
  if (!handlers.onUpdate) return
  handlers.onUpdate(buildResult().text, {
    elapsedMs: elapsedMs(),
    durationSec: Math.round(elapsedMs() / 1000),
    segmentIndex: Math.min(st.segments.length + 1, MAX_SEGMENTS),
    segmentCount: st.segments.length,
    maxMs: MAX_TOTAL_MS,
    recording: st.recording,
    hasAudio: st.segments.some((s) => !!s.tempFilePath),
    final: !!final
  })
}

/* ---------------- 计时器 ---------------- */

function startTicker() {
  stopTicker()
  const s = st
  st.ticker = setInterval(() => {
    if (st !== s) return // 属于已结束的旧会话
    if (!st.recording) return
    emitUpdate()
  }, 200)
}

function stopTicker() {
  if (st.ticker) {
    clearInterval(st.ticker)
    st.ticker = null
  }
}

/* ---------------- 分段循环 ---------------- */

function beginSegment() {
  st.segStopped = false
  st.segStart = Date.now()
  try {
    // duration 到点自动 onStop（上限 60s），我们接着开下一段
    getManager().start({
      duration: SEGMENT_MS,
      format: 'pcm', // T3.2：裸 PCM（16kHz/16bit/mono），帧拿得到响度；停段后加 WAV 头持久化
      sampleRate: 16000,
      numberOfChannels: 1,
      encodeBitRate: 48000,
      // onFrameRecorded 按帧大小回调（官方文档仅 mp3/pcm 支持）：4KB≈128ms@32KB/s，
      // 正好贴 FRAME_TICK_MS=120 的节流节奏；不传部分平台不出帧（对抗审查 P1-5）
      frameSize: 4
    })
  } catch (e) {
    onError({ errMsg: '录音启动失败' })
  }
}

function scheduleNextSegment(delay) {
  const s = st
  setTimeout(() => {
    // 旧会话的续段定时器晚到：别在用户已重新开始的新录音上再开一段
    if (st !== s) return
    if (st.recording && !st.stopRequested && !st.ended) beginSegment()
  }, delay || SEGMENT_GAP_MS)
}

function shouldStop() {
  return st.segments.length >= MAX_SEGMENTS || st.totalMs >= MAX_TOTAL_MS - 400
}

/* ---------------- 录音回调 ---------------- */

function flushCancelWaiters() {
  const list = cancelWaiters
  cancelWaiters = []
  for (let i = 0; i < list.length; i++) list[i]()
}

function onStop(res) {
  flushCancelWaiters() // 原生已回 stop：cancel 后等着重录的调用可以放行
  // cancel / stop 兜底等不到原生 onStop 就超时放了行，新录音已经开始：这时迟到的 onStop 属于旧录音。
  // 只吞「新一段刚开录、也不是用户主动喊停」的那一次（用户主动点停时 stopRequested 为真，不会被误吞）
  const orphan = Date.now() < orphanUntil
  if (orphan) orphanUntil = 0
  if (!st.recording) return
  // 旧 stop 的迟到回调 FIFO 必先到：orphan 期内第一个 onStop 无条件吞（除非是用户主动喊停）
  if (orphan && !st.stopRequested) return
  if (st.segStopped) return // ⚠️ 防 iOS 双触发：一段只处理一次
  st.segStopped = true
  st.consecutiveErrors = 0

  const durMs = Number((res && res.duration) || 0) || Math.max(Date.now() - st.segStart, 0)
  const tempFilePath = (res && res.tempFilePath) || ''

  if (!tempFilePath) {
    // 本段没拿到音频文件：按软错误处理，保住前面的段，连续两次才收尾
    st.consecutiveErrors += 1
    emitUpdate()
    if (st.consecutiveErrors >= 2 || shouldStop()) {
      finish('error')
      return
    }
    scheduleNextSegment(500)
    return
  }

  st.totalMs += durMs
  const seg = {
    tempFilePath: tempFilePath,
    text: '', // 原生方案不产出实时文本，识别由服务端 ASR 完成
    durationSec: Math.round(durMs / 1000)
  }
  st.segments.push(seg)
  // ⚠️ 立刻持久化：temp 文件会被系统清理。T3.2：读裸 PCM 加 44B WAV 头写到
  // USER_DATA_PATH；失败退回原 temp 路径（当次仍可上传，服务端解析失败会明确 422）
  st.pendingPersist.push(
    persistPcmAsWav(tempFilePath).then((saved) => {
      if (saved) seg.tempFilePath = saved
    })
  )

  emitUpdate()

  if (st.stopRequested) {
    finish('user')
    return
  }
  if (shouldStop()) {
    finish('max')
    return
  }
  scheduleNextSegment()
}

function onError(res) {
  flushCancelWaiters()
  if (!st.recording) return
  if (st.stopRequested) {
    finish('user')
    return
  }
  if (st.segStopped) return
  st.segStopped = true
  st.consecutiveErrors += 1

  // ⚠️ 报错也要保住已录的段（segments 保留），允许续段
  const msg = (res && (res.errMsg || res.msg || res.message)) || '录音中断'
  const fatal = /privacy|not declared|auth|deny|permission/i.test(msg)
  if (handlers.onError) {
    handlers.onError({
      code: fatal ? 'record_denied' : 'record_error',
      message: msg,
      retcode: (res && res.retcode) || 0,
      keptText: buildResult().text
    })
  }
  emitUpdate()

  // 没权限 / 隐私接口未声明：续录也没用，直接收尾
  if (fatal) {
    finish('error')
    return
  }
  // 连续两次报错就收尾，避免无限重试把用户卡住
  if (st.consecutiveErrors >= 2 || shouldStop()) {
    finish('error')
    return
  }
  scheduleNextSegment(500)
}

/* ---------------- 收尾 ---------------- */

function finish(reason) {
  if (st.ended) return
  st.ended = true
  st.recording = false
  st.segStopped = true
  stopTicker()
  lastFrameAt = 0

  const s = st
  let flushed = false
  const done = () => {
    if (flushed) return
    flushed = true
    if (st !== s) return // 等落盘期间被 cancel / 重新 start：这次结果作废
    const result = buildResult()
    lastResult = result
    emitUpdate(true)

    if (handlers.onEnd) handlers.onEnd(result, reason)

    const resolve = pendingResolve
    pendingResolve = null
    if (resolve) resolve(result)
  }

  // 等落盘再交结果：wav 已写到 USER_DATA_PATH（持久），试听页若先拿到 temp 路径会放不出也传不上
  const waits = s.pendingPersist
  if (!waits.length) {
    done()
    return
  }
  Promise.all(waits).then(done, done)
  setTimeout(done, PERSIST_WAIT_MS)
}

/** T3.1：只读快照（不消费、不动 st）——onUnload 暂存恢复用。
 *  录音中（cancel 前）按 st 现值；已收尾按 lastResult（含 hasVoice）。
 *  返回 { segments:[{tempFilePath}], durationMs, durationSec, hasVoice }，无段时 segments=[] */
function snapshotDraft() {
  if (st.ended && lastResult) {
    return {
      segments: (lastResult.segments || []).slice(),
      durationMs: lastResult.durationMs || 0,
      durationSec: lastResult.durationSec || 0,
      hasVoice: lastResult.hasVoice === undefined ? null : lastResult.hasVoice
    }
  }
  const segs = st.segments.filter((s) => !!s.tempFilePath)
  const ms = elapsedMs()
  return {
    segments: segs.slice(),
    durationMs: ms,
    durationSec: Math.round(ms / 1000),
    hasVoice: st.frameCount > 0 ? st.everLoud : null
  }
}

/** 当前（或刚结束）会话已拿到的分段文件：onUnload 清残留用。草稿建立前只有这里能拿到 */
function lastSegments() {
  return ((lastResult && lastResult.segments) || st.segments || []).slice()
}

/** 删除本地录音文件（上传成功 / 放弃草稿后调用）；失败静默，留给「清理本地缓存」兜底。
 *  ⚠️ FileSystemManager 没有 remove 方法（旧代码 fs.remove 永远抛错被吞，文件从未删掉过）：
 *  saveFile 落盘的文件用 removeSavedFile 删，其余（temp 残留/USER_DATA_PATH 的 wav）用 unlink 删。 */
function removeFiles(paths) {
  const list = (Array.isArray(paths) ? paths : [paths]).filter((p) => !!p)
  if (!list.length) return
  const fs = wx.getFileSystemManager()
  list.forEach((p) => {
    try {
      fs.removeSavedFile({
        filePath: p,
        fail: () => {
          try {
            fs.unlink({ filePath: p, fail: noop })
          } catch (e) {
            /* ignore */
          }
        },
        complete: () => {}
      })
    } catch (e) {
      /* ignore */
    }
  })
}

/* ---------------- 对外 API ---------------- */

function init(opts) {
  handlers = {
    onUpdate: (opts && opts.onUpdate) || noop,
    onError: (opts && opts.onError) || noop,
    onEnd: (opts && opts.onEnd) || noop,
    onFrame: (opts && opts.onFrame) || null
  }
  getManager()
}

function start() {
  if (st.recording) return Promise.resolve()
  st = freshState()
  st.recording = true
  lastFrameAt = 0
  startTicker()
  beginSegment()
  emitUpdate()
  return Promise.resolve()
}

function stop() {
  if (!st.recording) return Promise.resolve(lastResult || buildResult())
  const s = st
  st.stopRequested = true
  const p = new Promise((resolve) => {
    pendingResolve = resolve
  })
  try {
    if (st.segStopped) finish('user')
    else getManager().stop()
  } catch (e) {
    finish('user')
  }
  // 兜底：个别机型 onStop 不回调，1.5s 后强制收尾（保留已录的段）
  setTimeout(() => {
    if (st === s && st.recording) {
      orphanUntil = Date.now() + ORPHAN_TTL_MS // 迟到的 onStop 别算进用户紧接着重开的新录音
      finish('user')
    }
  }, 1500)
  return p
}

/**
 * 作废当前录音。正在录时等原生 onStop 回来（或 CANCEL_WAIT_MS 超时）才 resolve：
 * 紧接着 start 会把这次迟到的 onStop 当成新一段的停止。
 */
function cancel() {
  const s = st
  stopTicker() // 旧会话的计时器要先清：换了状态对象之后它只会空转，永远不会被停
  st = freshState()
  pendingResolve = null
  if (s.recording && !s.segStopped) {
    return new Promise((resolve) => {
      let settled = false
      const done = (timedOut) => {
        if (settled) return
        settled = true
        // 超时放行：原生若之后才回 onStop，onStop 会把它当旧录音的迟到回调
        if (timedOut) orphanUntil = Date.now() + ORPHAN_TTL_MS
        resolve()
      }
      cancelWaiters.push(() => done(false))
      setTimeout(() => done(true), CANCEL_WAIT_MS)
      try {
        getManager().stop()
      } catch (e) {
        done(false)
      }
    })
  }
  return Promise.resolve()
}

function isRecording() {
  return !!st.recording
}

function getResult() {
  return lastResult || buildResult()
}

/**
 * 检查/申请麦克风权限：返回 Promise<'granted' | 'denied' | 'unavailable' | 'unknown'>
 * - denied：用户拒绝过 → 页面引导去设置打开
 * - unavailable：授权本身被平台拦下（如 errno 112：后台《用户隐私保护指引》没声明麦克风），
 *   去设置里也开不了，只能提示稍后再试
 * - unknown：系统异常等未知失败 → 不放行、不乱引导去设置
 */
/**
 * 先过平台隐私确认（onNeedPrivacyAuthorization → 页面弹层 → 带 buttonId 的 resolve），
 * 再 authorize：同意状态未被平台认可时裸调 authorize 只会 errno 112（2026-12-16 指引更新
 * 触发全量重新同意 → 全量用户录音挂死）。基础库没有 requirePrivacyAuthorize（<2.32.3）
 * 就直接放行去 authorize（老版本平台不拦）。
 * ⚠️ 兜底 2.5s：个别机型/工具上 requirePrivacyAuthorize 不回调（2026-12-16 墨菲模拟器实证），
 * 超时照样放行去 authorize，errno 112 由 classifyAuthorizeFail 兜底归类。
 */
const PRIVACY_WAIT_MS = 2500

function ensurePrivacy() {
  return new Promise((resolve) => {
    if (!wx.requirePrivacyAuthorize) {
      resolve()
      return
    }
    let settled = false
    const done = () => {
      if (settled) return
      settled = true
      resolve()
    }
    setTimeout(done, PRIVACY_WAIT_MS)
    wx.requirePrivacyAuthorize({ success: done, fail: done })
  })
}

function classifyAuthorizeFail(e) {
  const msg = String((e && (e.errMsg || e.message)) || '')
  const errno = Number((e && (e.errno || e.retcode)) || 0) || 0
  // 审查 F-45：errno 112 或隐私协议未声明（中英文文案）都属于平台侧拦下，去设置也开不了；
  // errMsg 措辞随基础库版本变化（privacy permission / privacy api / not declared…），
  // 按「privacy」大词兜底匹配，别写死一句（2026-12-16 死锁实证）
  if (errno === 112 || /not declared in the privacy agreement|privacy agreement|privacy|隐私.{0,6}(声明|协议|指引|授权)/i.test(msg)) {
    return 'unavailable'
  }
  if (errno === 104 || /auth deny|authorize:fail|permission denied|deny/i.test(msg)) {
    return 'denied'
  }
  return 'unknown'
}

function checkPermission() {
  return new Promise((resolve) => {
    const askAuthorize = () => {
      // authorize 之前先过平台隐私确认（2026-12-16 死锁修复）：requirePrivacyAuthorize
      // 触发 onNeedPrivacyAuthorization → 录音页弹层，用户在带 buttonId 的按钮上点
      // 「同意并继续」后才放行；同意状态正常时它瞬时 success 直通。
      ensurePrivacy().then(() => {
        wx.authorize({
          scope: 'scope.record',
          success: () => resolve('granted'),
          fail: (e) => resolve(classifyAuthorizeFail(e))
        })
      })
    }
    wx.getSetting({
      success: (res) => {
        const auth = res.authSetting || {}
        if (auth['scope.record'] === false) {
          resolve('denied')
          return
        }
        askAuthorize()
      },
      // 审查 F-45：getSetting 失败不再 fail-open 当已授权放行，继续走 authorize 由平台裁决
      fail: () => askAuthorize()
    })
  })
}

module.exports = {
  init: init,
  start: start,
  stop: stop,
  cancel: cancel,
  isRecording: isRecording,
  getResult: getResult,
  getElapsedMs: elapsedMs,
  removeFiles: removeFiles,
  lastSegments: lastSegments,
  snapshotDraft: snapshotDraft,
  checkPermission: checkPermission,
  MAX_SEGMENTS: MAX_SEGMENTS,
  MAX_TOTAL_MS: MAX_TOTAL_MS,
  SEGMENT_MS: SEGMENT_MS
}
