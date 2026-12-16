# 发布前质量审计 · TEST-RESULTS（2026-12-16）

## 环境

- 执行位：1 号机 dell，Linux，Go 1.23.4，Node v24.14.0，Python 3.13.5
- 代码基线：`audit/release-2026-12-16` @ `c98da71`（master v0.2.43）

## 基线（2026-12-16 03:25 CST）

| 检查项 | 命令 | 结果 | 轮数/数量 | 备注 |
|---|---|---|---|---|
| Go 单测 | `cd server && go test ./...` | ✅ 全绿 | 9 包 ok + 3 无测试包 | api/auth/httpx/janitor/ledger/mp3/review/settings/wav |
| 后端冒烟 | `bash scripts/dev_smoke.sh`（MOCK_AI=1，临时库） | ✅ PASS=163 FAIL=0 | 163 | 端口 8177 预检通过 |
| H5 UI 静态闸 | `python3 scripts/ui_gate.py` | ✅ 全绿 | 类名133/变量50/对比度36×2 | 零外链/类名/变量/对比度 |
| 小程序 JS 语法 | `node --check` 全量 JS | ✅ 通过 | — | miniprogram/server web/tests e2e |
| Python 语法 | `python3 -m py_compile` scripts/*.py | ✅ 通过 | — | — |
| JSON 合法性 | miniprogram/**/*.json | ✅ 通过 | — | — |

## 各轮测试记录

| 轮次 | 命令/方法 | 结果 | 证据/备注 |
|---|---|---|---|
| 2–5,7,11,13 | 子代理只读审计 + B 隔离子实例动态复现（MOCK_AI=1 临时库，不碰生产/现有数据） | 完成 | B 复现 F-05 门禁不一致、F-19 订阅 30/30 返回 200、F-18 快照含 ref_answer；Git 历史 209 commits 密钥扫描无命中；Go test/dev_smoke/ui_gate/JS 静态基线全绿 |
| 8,9,14,16,17,18,20 | 子代理 A 只读静态审计（小程序生命周期/隐私/录音/网络/布局/全流程） | 完成（静态） | 新发现 F-43..F-51；16/20 轮无新增独立阻塞；未做真机/DevTools 验证（标 manual） |
| 10,12,15 | 子代理 B 只读静态审计（后端 janitor/对账/growth/账本/输入边界/超时重试） | 完成（静态） | 新发现 F-52..F-61；本批未启动动态实例（后续修复回归时补隔离验证）；已核验 LLM 重试上限、FailRound+退款同事务、扣费幂等、单连接无嵌套死锁、参数化/表列白名单 |
| 修复批 1–3 | 每批本地回归（node --check / ui_gate / go test / dev_smoke / 免密 guard 实测） | 通过 | F-01..F-04 / F-05..F-07 / F-46；详见 FIXES.md；F-46 真机交互尚未跑（标 manual） |
| 修复批 4 | node --check / ui_gate / go test ./... / dev_smoke | 通过 | 14 文件 | F-08..F-17 + F-29/F-32/F-33/F-35/F-51；真机交互待核验（manual） |
| 19 | 性能静态审计（主 Agent 逐项核对） | 完成 | 无新增 | 启动：app.onLaunch 异步登录、login() in-flight 去重（api.js loginPromise）、theme.apply 同值跳过 setData、lazyCodeLoading=requiredComponents。手势：home.wxs 视图层拖拽不经过 setData。列表：growth history 封顶 50、ICONS 15 枚 6.1KB 模块级一次构建、cachedGet TTL 缓存。录音：200ms ticker→1s setData、onFrame 120ms patch≈100B。包体：源码 828K（主包上限 2M）。内存：定时器/异步守卫批4-5 已覆盖。结论：无 P0-P2；上线前不做客户端微优化（回归风险>收益） |
| 修复批 6 | go test ./...（含更新后 TestSceneSnapshotStripsRefAnswer）/ dev_smoke 163 例 / go build | 通过 | 072770a；11 文件；F-18..F-27、F-42、F-52..F-62（F-57 转 DEFERRED）；门禁 fail-closed、限流补全、快照脱敏+source、时长上限、账本口径、打卡事务、janitor 回收 |
| 21 | B 子代理对抗性复核批1-6 修复（git show 全量 diff + 当前代码终态核对） | 完成 | 8 条 P1 全验真实修复；批6 17/19 干净；收敛 F-52 丢条件（→F-64 批7修复）；F-56 残留确认为合意设计；F-05 台账勘误 20/min |
| 22 | B 子代理攻击者视角复查（限流键/门禁/快照/兑换/打卡/janitor/认证/通用 8 区） | 完成 | 无新可利用漏洞；新增 F-63/F-64/F-65；F-22 精确化（nginx 必须覆写 X-Real-IP，部署核验强制项）；攻击面较修复前显著收敛 |
| 修复批 7 | go test ./...（9/9 ok）/ dev_smoke 163 例 | 通过 | aaf53b3；janitor.go+member.go；F-64 UPDATE 补状态条件+DELETE 只删 void 轮；F-63 订阅 accepted 升级 |
| 25（最终回归） | go test ./... / dev_smoke 163 / ui_gate / node --check 全量 JS | 全绿 | go test 9 包 ok；dev_smoke PASS=163 FAIL=0；ui_gate 零外链/类名/变量/对比度全绿；全部 JS 语法 OK。审计分支最终基线 @aaf53b3 |
| 23 | A 子代理核心失败场景复查（登录/内容/录音/提交/轮询/报告/打卡/兑换/中断 9 链路 + 3 组新分支组合） | 完成 | 全链路兜底完整（401 重登重放、finish 失败自愈链、轮询超时三出路、报告 _visible/_alive 守卫、打卡幂等）；新增 F-66/F-67 两个 P3 边缘 GAP 记录不修；结论：可上架 |
| 发布执行（2026-12-16） | 生产部署核验 + 体验版流水线 | 完成 | 后端 20261216b：healthz mock_ai=false、dev-login 403、F-22 生产闭环、协议文案已刷（长按=0）；tag v0.2.44 触发 Actions smoke→upload |
