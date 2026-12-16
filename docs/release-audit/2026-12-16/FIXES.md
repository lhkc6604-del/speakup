# 发布前质量审计 · FIXES（2026-12-16）

> 每批修复记录：问题编号、改动文件、commit、影响分析、回归结果、独立复核结论。
> 纪律：主 Agent 唯一写入；每批一个本地 commit；不 push、不上传体验版、不碰生产配置/DB/迁移。

| 批次 | 问题编号 | 摘要 | 改动文件 | Commit | 回归 | 复核 | 状态 |
|---|---|---|---|---|---|---|---|
| 1 | F-01..F-04 | P1 前端：兑换跳转死页、redeeming 不复位、首页门禁 fail-open/开关判断、关于九言隐藏 | report-load.js, me.js, me.wxml, home.js | fd415ce | node --check 全量 JS ✅；ui_gate ✅ | 待独立复核 | FIXED |
| 2 | F-05..F-07 | P1 后端/登录：queue/commit 缺限流；生产允许 ADMIN_NO_PASSWORD；非开发版降级 dev-login | api.go, daily_queue.go, main.go, utils/api.js | 95fcc7e | go test ./... ✅；dev_smoke 163/0 ✅；ADMIN_NO_PASSWORD+MOCK_AI=0 启动拒绝实测 ✅；node --check ✅ | 待独立复核 | FIXED |
| 3 | F-46 | P1 合规：声纹敏感个人信息未单独同意且进页自动开录 | record.js, record.wxml, record.wxss, utils/config.js | 059aacb | node --check ✅；ui_gate ✅；已核验无残留 auto-start 调用；真机录音/协议链接交互待真机核验 | 待独立复核 | FIXED |
| 4 | F-08..F-17 · F-29/F-32/F-33/F-35/F-51 | P2/P3 客户端：静音提交防重入、缓存污染、报告开关布尔化、成长/我的错误态、历史筛选 source/category、已练集合、加载错误透传、今日推荐来源注入、移除预检 + 保守隐私兜底、P3 小修 | record.js, story-detail.js, prep.js, app.js, stories.js, growth.js, growth.go, me.js, me.wxml, api.js, scenes.js, scenes.wxml, report.js, report.wxml | bd12238 | node --check 全量 JS ✅；ui_gate ✅；go test ./... ✅；dev_smoke 163/0 ✅ | 待独立复核 | FIXED |
| 5 | F-11/F-34/F-41/F-43/F-44/F-45/F-48/F-49/F-50 | P2/P3 客户端：自选题重练恢复、splash 定时器清理、音频下载 401 重登重试、提交后本地录音文件清理、兼容分支建轮参数统一、权限判定不再 fail-open、报告页音频生命周期守卫、轮询页异步竞态守卫、多页卸载回调守卫 | record.js, report.js, report-load.js, home.js, stories.js, scenes.js, agreement.js, growth.js, api.js, recorder.js, ref.js | 0e501fb | node --check 全量 JS ✅；ui_gate ✅ | 待独立复核 | FIXED |
| 6 | F-18/F-19/F-20/F-21/F-23/F-26/F-27/F-42/F-52/F-53/F-55/F-56/F-58..F-62 · F-25部分 · F-57转DEFERRED | P2 服务端安全与一致性：门禁 fail-closed（gate 查询失败拒绝）、限流补全（wx-login/redeem/subscriptions/me/改密）、roundView 快照脱敏 ref_answer/ref_note + 补 source 字段、音频时长统一上限校验、会员天数口径统一（含起算日 N 天+永久哨兵保护）、打卡 checkin+commit 同事务、admin 对账改 EXISTS 半连接、janitor SweepPending 不再清 audio_files、kickQuotaSkip 过期清理、后台改密 72 字节+独立限流、ADMIN_PATH 日志不回显 | gate.go, practice.go, practice_test.go, auth.go, api.go, member.go, admin.go, p0.go, growth.go, janitor.go, config.go | 072770a | go test ./... 全绿 ✅（含更新后 TestSceneSnapshotStripsRefAnswer）；dev_smoke 163/0 ✅ | 待独立复核 | FIXED |
| 7 | F-64/F-63 · F-05 台账勘误 | 21/22 轮复核收敛：janitor SweepPending UPDATE 补回 status/committed 条件 + DELETE 只删实际 void 轮（防竞态误删已提交轮报告）；订阅 accepted 0→1 升级（订阅配额不再低估）；F-05 台账限流口径勘误（20/min） | janitor.go, member.go | aaf53b3 | go test ./... 9/9 ✅；dev_smoke 163/0 ✅ | 待独立复核 | FIXED |
