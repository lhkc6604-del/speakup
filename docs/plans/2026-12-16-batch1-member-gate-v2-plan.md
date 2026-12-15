# 批1 方案：会员门 v2「橱窗 + 动作弹卡」（v0.2.40）

> 2026-12-16 · 龙哥拍板：①未激活可预览首页、点卡片弹码卡；②滑动换题放行；③拆整页锁；④激活弹窗删小红书步骤；⑤删免费剩余卡；⑥审核用现成 review_mode 一键开关。

## 1. 背景与病根

批次D（12-08）立门禁时的前提是「防抓包抄题 → 内容接口全 403 → 整页锁死」。私域定位（小红书流量）要求「首页是橱窗，用户看得见才想买」。锁装错了层：**页面级 → 动作级**。

第一性原理漏斗：**看（橱窗：首页全可看）→ 动（意图：点想练的）→ 付（收银：此刻弹码卡）→ 用（输码激活、落回原处）**。

## 2. 目标态四态表

| 态 | 判定 | 首页 | 动作门 3 触点 | 滑动换题 | 我的页 |
|----|------|------|--------------|----------|--------|
| 未激活 | `gate_enabled && !activated && !memberUiHidden` | 橱窗完整渲染 | 弹码卡 | 放行 | pill「未激活会员」+ 激活入口 |
| 已激活 | `activated` | 正常 | 正常 | 正常 | 会员徽章（现有逻辑不动） |
| 审核态 | `review_mode` 或 `member_ui_visible=false`（即 memberUiHidden） | 正常 | **放行不弹** | 放行 | 中性口径，付费 UI 自动隐藏（现有机制不动） |
| 会员过期 | `member_until < today` | 同未激活 | 同未激活 | 放行 | 「未激活会员」+ 激活入口（即续费路径） |

memberUiHidden = home.js gateView 现有计算（`review_mode || member_ui_visible===false`），复用不新造。

## 3. 服务端改动（唯一 1 行）

**api.go:92**：`GET /v1/home` 摘出 `s.withGate(...)` → `s.withUser(s.handleHome)`。

为什么练习接口不用动（论证，给审查重点看）：
- `POST /v1/practice/rounds` **已有内部门禁**（practice.go:376-382 审查 S1）：`ref_id>0 && gateLocked(u)` → 403 gate_locked（防借建轮次读题）；自选材料 ref_id<=0 放行是批次D 有意设计（练自己的内容不泄露题库）。
- AI 点评额度由 quota 扣费体系管（quota_ledger，未激活 free 桶 total=0 必拒）。
- `rounds/{id}`（读报告）不拦：历史报告是已付费资产/自选材料快照，会员过期回看不该 403。
- `swap`/`queue` 无 gate：用户拍板滑动放行，维持现状。
- handleHome 内部干净（content.go:182-202 streak/quota/dailyContent），摘包装无副作用。
- 生产 settings：gate_enabled=true、review_mode=false、free_trial_total=0、member_ui_visible=true——改动上线后未激活立刻进橱窗态，无需后台操作。

测试后果：gate_test.go 若有 `/v1/home` 403 断言需同步改为 200（执行时 grep 核对）。

## 4. 小程序改动

### 4.1 home 页

- **home.wxml**：删整页锁两块（:42-51 gate-card ×2）+ trial-tip（:55「新用户福利」）→ 全删无死码；新增 gate-sheet 弹卡块（页尾，蒙层+卡片）。
- **home.js**：
  - 删 `applyGateOnly`（:770-786）及调用分支（:340-346 `/v1/home 403 → applyGateOnly`）；gate_locked 特判随 403 消失，/v1/home 失败走既有 failed 态。
  - 新增守卫 `requireActivated(pendingNav)`：`!gv || gv.memberUiHidden || gv.activated → 放行（审查 P1-4 fail-open：gate 拉取失败为 null 时放行，弱网不误拦审核员；服务端动作接口 403 兜底，不误放权益）`；否则存 `_pendingNav`、`setData({gateSheetOpen:true})`。
  - `goModule`(:963)/`goSceneCat`(:1015) 开头插守卫，原逻辑体改为 pendingNav 回调。
  - **goDaily 守卫位置（审查 P0-1）**：插在吞点击分支（:992 `_swallowTap`）与 reviewing 判断（:998）**之后**——守卫在最前会截走滑动换题后系统派发的 click，吞分支被绕过 → 锁态用户滑一次弹一次卡。
  - 新增 `closeGateSheet`（蒙层/先看看）、`gateRedeem`（调 `api.redeem`，成功：toast + `api.invalidate('/v1/gate')+('/v1/home')` + **本地先置 activated=true 后直接分发 `_pendingNav`，不再过守卫（审查 P1-5：TTL_USER=15s 缓存可能仍返回未激活，重过守卫会二次弹卡死循环）**；失败：行内 `gateSheetErr` 透传 err.message）。
  - gate 数据：沿用 onLoad/onShow 拉 `/v1/gate`（TTL 缓存），激活成功后 invalidate 强刷。
- **home.wxss**：gate-sheet 样式，**全部 token**（--surface/--text-primary/--text-secondary/--brand/--brand-soft/--line），三主题自动适配，禁止写死颜色。

### 4.2 弹卡规格（对标稳稳表达截图，保 UI 风格换文案）

```
蒙层（半透明黑 + catchtouchmove 防穿透，点击关闭）
└ 底部滑入卡片（圆角 24rpx 上沿，--surface 底）
  ├ 标题「开通会员」
  ├ ✓ 海量表达题库，持续更新
  ├ ✓ AI 深度点评，找到表达不足
  ├ ✓ 真实场景模拟，提升临场表达能力
  ├ 说明行「兑换码，激活会员权益」
  ├ 🔑 输入框（占位「请输入兑换码」）+ 主按钮「兑换」（loading 态）
  ├ 错误行 gateSheetErr（红字，行内）
  └ 次按钮「先看看」（关闭）
```

成功落回：`_pendingNav` 是 `{type:'module'|'sceneCat'|'daily', data}`，激活后按 type 分发到原跳转（含 goDaily 的分流落页逻辑 module→页）。

### 4.3 growth 页

- wxml :15-25 gate-card 整块删 + **:32 trial-tip 引用一并删（审查 P1-3 漏项）**；js 对应 gate 分支删（含 :95 gate_locked 死码顺带清）；growth.wxss :304-328 gate 类删。
- **home.wxss :511-553 `.gate-card` 系 + `.trial-tip`/`.trial-link` 死样式一并删**（无死码承诺）。数据接口（checkins/summary）本就无 gate，正常渲染 0 数据。

### 4.4 me 页

- wxml :29-34 gate-soft 卡整块删（+js gateTrialLeft）。
- js :181 未激活 pill：`'免费用户 · 剩余 left/total 次'` → `'未激活会员'`（isMember 分支与 uiHidden 中性口径不动；js:59/176 quotaLabel 同步收敛）。
- wxml :174 步骤1「在小红书找到本服务店铺…」删，2→1、3→2 重排。
- js :4-5 头注释更新为批1 v2 口径。

## 5. 审核联动（复用，不新建）

后台 dashboard「快速过审」大按钮 + 「审核与门禁」页开关**已存在**（admin.js :887-893/:1023-1048）。批1 接线 = 动作门守卫读 memberUiHidden（已含 review_mode）→ 审核态放行不弹卡；弹卡块不受 memberUiHidden 控制额外隐藏（守卫在源头拦了，审核态根本走不到弹卡）。

SOP 两行写进手册 §14：提审前 dashboard 点亮「快速过审」+ 后台生成永久测试码（9999-12-31）填提审版本备注；过审后熄灭。

## 6. 测试与验收

- **go test**：新增 2 例——①gate on+trial 0 未激活 `GET /v1/home` → 200（橱窗可看）；②review_mode=true → 200。核对 gate_test.go 既有 /v1/home 403 断言并修正。
- **dev_smoke.sh**：先全量跑，gate 相关断言（若有整页锁/403 用例）同步改。
- **mp-murphy.js（审查 P1-2）**：M33/M34（tools/mp-murphy.js:1727-1800）断言「/v1/home 403→整页未激活卡、growth 未激活卡、.gate-btn、.trial-link」改造后必红——重写为橱窗态断言（首页正常渲染+无 gate-card+点模块卡弹 gate-sheet）。
- **ui_gate.py**：样式闸过。
- **墨菲清单**：审核开关切换生效时效（gate 缓存 TTL）；未激活+断网点卡片（弹卡不白屏）；兑换中重复点击（loading 防抖）；错误码 3 次；会员过期态回看报告不 403；三主题下弹卡可读性；滑动放行不误弹卡；激活成功自动落回原页；`_pendingNav` 残留（关闭弹卡要清）。
- **真机验收（龙哥）**：iPhone+安卓 未激活态看橱窗→点卡片弹卡→输码激活→落回原处；滑动换题顺畅；审核开关切换双态截图。

## 7. 发版与部署

bump v0.2.40 → CHANGELOG 行（待回填列）→ push → master 闸 E2E → tag v0.2.40 → Actions 双绿 → 回填 → 核验闸 → tx 构建 `CGO_ENABLED=0 go build -ldflags "-s -w"` → yun 镜像 20261215d（备份 speakup.bak-1215d）→ healthz 双路 + /v1/home 未激活 200 探活。

## 8. 回滚点

代码：git revert 单提交（服务端 1 行 + 前端各页独立可拆）。部署：yun `speakup.bak-1215d` + compose tag 回 20261215c。开关兜底：任何弹卡异常，后台点亮「快速过审」即回到全放行态（线上止血不用发版）。

## 9. 不做什么（防扩散）

- 不加对标的顶部「有兑换码？」banner（龙哥未要求）。
- 不动 quota/ledger 体系、不动 member_ui_visible 语义、不动 swap/queue。
- 不做 06 会员四态/续期/永久升级（后移批2+）。
- 不做白名单（review_mode 已替代）。
