# 发布前质量审计 · SECURITY（2026-12-16）

> 敏感值原文一律不写入本文件（只记类型、位置、处置建议与是否已轮换）。

## 待检查项

- [x] 学员端接口鉴权与用户数据隔离（rounds/reports/audio/practice/growth）
  - 结论：所有用户侧读写均带 `user_id` 过滤，未发现 IDOR；`GET /v1/rounds/{id}` 不套 gate 为产品设计（历史报告资产）且校验归属（F-28 WONTFIX）。
  - 残余：`roundView` 把 `topic_snapshot` 原样返回，含 `ref_answer/ref_note`，绕过 `report_show_ref_answer` 开关（F-18，待修）。
- [x] 后台接口鉴权（X-Admin-Token / 隐藏路径 / 暴力破解限流）
  - 结论：管理端 token 12h、内存态；登录失败 5/15min/IP；隐藏路径已做 normalize。
  - 残余：`ADMIN_NO_PASSWORD=1` 可直接登录且 login-mode 公开（F-06，待修）；改密旧密码比较无限流、新密码 rune 10–64 与 bcrypt 72 字节上限不一致（F-23）；`ADMIN_PATH` 原值日志泄漏（F-25）；TRUST_PROXY 必须置 1 否则全局限流桶共享（F-22）；本地 `.tmp-diag` 含生产后台路径（F-39，不入库）；admin SPA 无 CSP/localStorage token（F-25）。
- [x] 激活码兑换并发、重复兑换、越权绑定
  - 结论：兑换在事务内条件 `UPDATE codes ... status='unused'`（含过期条件），并发不会双用；会员时长按用户更新。
  - 残余：兑换无限流、404/409/410 可枚举码状态（F-26）；兑换与后台 `member_days` 天数口径差 1 天（F-55）。
- [x] 配额账本 quota_ledger 唯一真相与并发扣费/退款幂等
  - 结论：Charge/Refund 幂等（按 round/bucket 计数），`quota_exhausted` 回滚，`FailRound`+退款同事务，单连接 `_txlock=immediate` 无嵌套死锁。
  - 残余：admin 对账 LEFT JOIN 重复计数（F-53）；打卡非事务（F-56）。
- [x] 输入校验（自选材料、标题/正文/昵称/参数、超长、非法 JSON）
  - 结论：JSON 体 1MB、参数化 SQL、路径 id 正整数、后台动态表/列白名单、转写截断 8000 rune、自选材料 rune/字节限制、音频 20MB 上限。
  - 残余：`client_duration_sec` 可传 Inf/超大值（F-61）；上传仅校验下界无上界（F-60）；多写接口缺限流（F-20/F-21）；越界体返回 400 而非 413（低风险记录）。
- [x] 敏感信息泄漏（日志、错误回显、公开文件、前端 bundle）
  - 结论：git 历史 209 commits 无密钥（仅 appid）；无密钥进 argv；错误回显未发现 token/code；微信 ErrMsg 透传（F-42→并入 F-21）。
  - 残余：`ADMIN_PATH` 无效时日志打印原值（F-25）；前端 `logout` 未接 UI（F-31）。
- [x] Git 历史与公开仓库敏感数据（仅记位置，不输出原文）
  - 结论：密钥扫描 clean；仅公开 appid。
- [x] 微信隐私保护指引、麦克风声明与授权流程
  - 结论：`__usePrivacyCheck__`、`scope.record` 描述、官方 `agreePrivacyAuthorization` 按钮/`openPrivacyContract`、三协议 Tab 均在。
  - 残余（重要）：协议承诺“录音前单独声纹同意/勾选后才录音/点击开始后录音”，实际无声纹协议同意步骤且自动开录（F-46，待修）；协议承诺记录长按删除，实际无删除入口/接口（F-47，待产品决策）；权限检查 fail-open/错误分类（F-45）；拒绝隐私弹窗文案（F-17）。
- [x] 生产环境配置（MOCK_AI=0、healthz、HTTPS、域名白名单、ALLOW_DEV_LOGIN）
  - 待生产只读核验：`/healthz` `mock_ai=false`、HTTPS/域名、`ADMIN_NO_PASSWORD`、`ALLOW_DEV_LOGIN=0`、`WX_*` 已配置、`TRUST_PROXY=1` 且 nginx 传 `X-Real-IP`、生产协议文案是否与 seed 一致、admin login-mode `no_password=false`。
  - 结论（代码）：`login()` 在非 develop 环境也会因 `wx_disabled` 回退 devLogin（F-07，待修）；`ADMIN_NO_PASSWORD` 无 prod 保护（F-06，待修）。
- [x] CI 安全（GitHub Actions Secrets、日志脱敏）
  - 结论：私钥仅 tag job、用后 shred、日志无密钥。
  - 残余：`actions/checkout@v4` 与 `npx miniprogram-ci@latest` 浮动版本（F-40，记录，发布前不动 CI）。

## 修复后复盘

（修复完成后回填：已修编号、验证方式、残余风险）
