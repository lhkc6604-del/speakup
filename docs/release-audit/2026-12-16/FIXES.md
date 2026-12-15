# 发布前质量审计 · FIXES（2026-12-16）

> 每批修复记录：问题编号、改动文件、commit、影响分析、回归结果、独立复核结论。
> 纪律：主 Agent 唯一写入；每批一个本地 commit；不 push、不上传体验版、不碰生产配置/DB/迁移。

| 批次 | 问题编号 | 摘要 | 改动文件 | Commit | 回归 | 复核 | 状态 |
|---|---|---|---|---|---|---|---|
| 1 | F-01..F-04 | P1 前端：兑换跳转死页、redeeming 不复位、首页门禁 fail-open/开关判断、关于九言隐藏 | report-load.js, me.js, me.wxml, home.js | fd415ce | node --check 全量 JS ✅；ui_gate ✅ | 待独立复核 | FIXED |
| 2 | F-05..F-07 | P1 后端/登录：queue/commit 缺限流；生产允许 ADMIN_NO_PASSWORD；非开发版降级 dev-login | api.go, daily_queue.go, main.go, utils/api.js | 95fcc7e | go test ./... ✅；dev_smoke 163/0 ✅；ADMIN_NO_PASSWORD+MOCK_AI=0 启动拒绝实测 ✅；node --check ✅ | 待独立复核 | FIXED |
