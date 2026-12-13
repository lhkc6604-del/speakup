#!/usr/bin/env bash
# 今日推荐预取队列接口的专项测试（2026-12-13）
# 验证：GET /v1/content/daily/queue 只读预取（不落 user_daily）、
#       POST /v1/content/daily/commit 落库确认、
#       commit 后 GET /v1/home 读到的就是提交的那道题。
# 用法: BASE=http://127.0.0.1:8177 bash scripts/smoke_daily_queue.sh
set -uo pipefail
BASE="${BASE:-http://127.0.0.1:8177}"
ADMIN_PW="${ADMIN_PW:-smoke-admin-12345}"

jget() { python3 -c "import sys,json;d=json.load(sys.stdin);print(eval('d'+'$1'))" 2>/dev/null; }
# 从 JSON 里按路径取值（避免 eval 的引号地狱）
jpath() {
  python3 -c '
import sys, json
try:
    d = json.load(sys.stdin)
except Exception:
    print("")
    raise SystemExit
for k in sys.argv[1].split("."):
    if k == "":
        continue
    try:
        d = d[int(k)] if isinstance(d, list) else d.get(k)
    except Exception:
        d = None
    if d is None:
        break
print("" if d is None else d)
' "$1" 2>/dev/null
}

fail() { echo "FAIL: $1"; FAILED=1; }
FAILED=0

# 0) 往「今日推荐」专属池里建几道题（daily_pool 是管理员维护的，seed 脚本不填它）
AT=$(curl -s "$BASE${ADMIN_BASE:-/admin}/api/login" -H 'Content-Type: application/json' \
  -d '{"password":"'$ADMIN_PW'"}' | jpath "token")
if [ -n "$AT" ]; then
  for i in 1 2 3 4; do
    curl -s -o /dev/null -X POST "$BASE${ADMIN_BASE:-/admin}/api/daily-pool/publish" \
      -H "X-Admin-Token: $AT" -H 'Content-Type: application/json' \
      -d "{\"title\":\"队列测试题 $i\",\"body\":\"这是一道用于验证预取队列的题目 $i\",\"tags\":\"测试\",\"hint\":\"慢慢说\"}"
  done
  echo "ok   往专属池建了 4 道题"
else
  echo "warn admin 登录失败，跳过建池（队列可能为空）"
fi

# 1) 登录拿 token
TOK=$(curl -s "$BASE/v1/auth/dev-login" -H 'Content-Type: application/json' \
  -d '{"device_id":"dq-probe-'$RANDOM'"}' | jpath "token")
[ -n "$TOK" ] || { echo "FAIL: 拿不到 token"; exit 1; }
AUTH="Authorization: Bearer $TOK"
echo "ok   登录拿 token"

# 2) 首页取当前题
HOME=$(curl -s "$BASE/v1/home" -H "$AUTH")
CUR_ID=$(echo "$HOME" | jpath "daily_topic.id")
CUR_MODULE=$(echo "$HOME" | jpath "daily_topic.module")
if [ -z "$CUR_ID" ] || [ "$CUR_ID" = "None" ]; then fail "首页拿不到当前题"; else echo "ok   当前题 id=$CUR_ID module=$CUR_MODULE"; fi

# 3) 预取队列：应有题，且不含当前题（不紧邻重复）
Q=$(curl -s "$BASE/v1/content/daily/queue?n=3" -H "$AUTH")
QCNT=$(echo "$Q" | python3 -c "import sys,json;d=json.load(sys.stdin);print(len(d.get('queue') or []))" 2>/dev/null || echo 0)
if [ "${QCNT:-0}" -gt 0 ]; then echo "ok   队列返回 $QCNT 题"; else fail "队列为空（专属池可能没数据）"; fi

# 4) 关键：预取不落库 —— 取队列后，GET /v1/home 的当前题不能变
HOME2=$(curl -s "$BASE/v1/home" -H "$AUTH")
CUR_ID2=$(echo "$HOME2" | jpath "daily_topic.id")
if [ "$CUR_ID" = "$CUR_ID2" ]; then echo "ok   预取未改服务端当前题（user_daily 未被动）"; else fail "预取把当前题改了：$CUR_ID → $CUR_ID2"; fi

# 5) 队列不含当前题
HAS_CUR=$(echo "$Q" | python3 -c "
import sys,json
d=json.load(sys.stdin); q=d.get('queue') or []
print('yes' if any(str(x.get('id'))=='$CUR_ID' for x in q) else 'no')" 2>/dev/null || echo no)
if [ "$HAS_CUR" = "no" ]; then echo "ok   队列不含当前题（exclude 生效）"; else fail "队列里出现了当前题"; fi

# 6) commit 落库：提交队列第一题，然后 GET /v1/home 应该读到它
QID=$(echo "$Q" | jpath "queue.0.id")
QMOD=$(echo "$Q" | jpath "queue.0.module")
QMOD=${QMOD:-topic}
if [ -z "$QID" ] || [ "$QID" = "None" ]; then
  echo "skip commit 校验（队列无题）"
else
  C=$(curl -s -X POST "$BASE/v1/content/daily/commit" -H "$AUTH" -H 'Content-Type: application/json' \
    -d "{\"module\":\"$QMOD\",\"id\":$QID}")
  COK=$(echo "$C" | jpath "ok")
  if [ "$COK" = "True" ]; then echo "ok   commit 落库成功"; else fail "commit 失败：$C"; fi

  HOME3=$(curl -s "$BASE/v1/home" -H "$AUTH")
  CUR_ID3=$(echo "$HOME3" | jpath "daily_topic.id")
  if [ "$CUR_ID3" = "$QID" ]; then echo "ok   首页当前题 = 提交的题（$QID）"; else fail "首页当前题=$CUR_ID3，提交的是 $QID"; fi
fi

# 7) commit 非法参数要报错（不能任意提交题库外的题）
BAD=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/v1/content/daily/commit" -H "$AUTH" \
  -H 'Content-Type: application/json' -d '{"module":"topic","id":999999999}')
if [ "$BAD" = "400" ] || [ "$BAD" = "404" ]; then echo "ok   commit 拒绝题库外的题（http $BAD）"; else fail "commit 非法题 id 返回 $BAD（应 400/404）"; fi

# 8) 未登录访问要 401
NOAUTH=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/v1/content/daily/queue")
if [ "$NOAUTH" = "401" ]; then echo "ok   未登录被拦（http 401）"; else fail "未登录访问返回 $NOAUTH"; fi

[ "$FAILED" = "0" ] && echo "== 预取队列接口测试全部通过 ==" || { echo "== 有失败项 =="; exit 1; }
