# 发布前质量审计 · SECURITY（2026-12-16）

> 敏感值原文一律不写入本文件（只记类型、位置、处置建议与是否已轮换）。

## 待检查项

- [x] 学员端接口鉴权与用户数据隔离（rounds/reports/audio/practice/growth）
  - 结论：所有用户侧读写均带 `user_id` 过滤，未发现 IDOR；`GET /v1/rounds/{id}` 不套 gate 为产品设计（历史报告资产）且校验归属（F-28 WONTFIX）。
  - 残余：无（F-18 已修：roundView 剥离 ref_answer/ref_note 后重打包，测试断言不泄漏 @072770a）。
- [x] 后台接口鉴权（X-Admin-Token / 隐藏路径 / 暴力破解限流）
  - 结论：管理端 token 12h、内存态；登录失败 5/15min/IP；隐藏路径已做 normalize。
  - 残余：TRUST_PROXY 必须置 1 否则全局限流桶共享（F-22，DEFERRED 待生产只读核实）；本地 `.tmp-diag` 含生产后台路径（F-39，不入库，清理需主人授权）；admin SPA 无 CSP/localStorage token、`ADMIN_PATH` 无效日志仅记长度（部分修复，CSP 后置记录，F-25）。已修：生产禁免密后台（F-06）、改密 72 字节上限+独立限流 5/15min/IP（F-23）。
- [x] 激活码兑换并发、重复兑换、越权绑定
  - 结论：兑换在事务内条件 `UPDATE codes ... status='unused'`（含过期条件），并发不会双用；会员时长按用户更新。
  - 残余：无（F-26 已修：redeem 5/min/用户限流；F-55 已修：兑换与后台统一含起算日共 N 天语义）。
- [x] 配额账本 quota_ledger 唯一真相与并发扣费/退款幂等
  - 结论：Charge/Refund 幂等（按 round/bucket 计数），`quota_exhausted` 回滚，`FailRound`+退款同事务，单连接 `_txlock=immediate` 无嵌套死锁。
  - 残余：无（F-53 已修：对账改 EXISTS 半连接；F-56 已修：checkin+commit 同事务+状态条件）。
- [x] 输入校验（自选材料、标题/正文/昵称/参数、超长、非法 JSON）
  - 结论：JSON 体 1MB、参数化 SQL、路径 id 正整数、后台动态表/列白名单、转写截断 8000 rune、自选材料 rune/字节限制、音频 20MB 上限。
  - 残余：越界体返回 400 而非 413（低风险记录）。已修：client_duration_sec 仅收有限值≤200s（F-61）、音频总时长统一上限校验（F-60）、wx-login/redeem/subscriptions/me 改密限流补全（F-20/F-21/F-26/F-19）。
- [x] 敏感信息泄漏（日志、错误回显、公开文件、前端 bundle）
  - 结论：git 历史 209 commits 无密钥（仅 appid）；无密钥进 argv；错误回显未发现 token/code；微信 ErrMsg 透传（F-42→并入 F-21）。
  - 残余：前端 `logout` 未接 UI（F-31，记录）；`ADMIN_PATH` 无效时日志仅记长度不回显（F-25 部分修复）。
- [x] Git 历史与公开仓库敏感数据（仅记位置，不输出原文）
  - 结论：密钥扫描 clean；仅公开 appid。
- [x] 微信隐私保护指引、麦克风声明与授权流程
  - 结论：`__usePrivacyCheck__`、`scope.record` 描述、官方 `agreePrivacyAuthorization` 按钮/`openPrivacyContract`、三协议 Tab 均在。
  - 残余：协议承诺记录长按删除，实际无删除入口/接口（F-47，待产品决策）。已修：声纹单独同意弹层+取消不自动开录（F-46）、权限判定不再 fail-open（F-45）、拒绝隐私弹窗文案（F-17）。
- [x] 生产环境配置（MOCK_AI=0、healthz、HTTPS、域名白名单、ALLOW_DEV_LOGIN）
  - 待生产只读核验：`/healthz` `mock_ai=false`、HTTPS/域名、`ADMIN_NO_PASSWORD`、`ALLOW_DEV_LOGIN=0`、`WX_*` 已配置、`TRUST_PROXY=1` 且 nginx 传 `X-Real-IP`、生产协议文案是否与 seed 一致、admin login-mode `no_password=false`。
  - 结论（代码）：已修——devLogin 仅 develop 环境允许（F-07）、`!MockAI && AdminNoPassword` 拒绝启动（F-06，启动拒绝实测通过）。
- [x] CI 安全（GitHub Actions Secrets、日志脱敏）
  - 结论：私钥仅 tag job、用后 shred、日志无密钥。
  - 残余：`actions/checkout@v4` 与 `npx miniprogram-ci@latest` 浮动版本（F-40，记录，发布前不动 CI）。

## 修复后复盘

（修复完成后回填：已修编号、验证方式、残余风险）
