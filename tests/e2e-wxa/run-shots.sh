#!/bin/bash
# 九言 UI 三主题截图 · 方案二本地（dell）
# 注意：dell 无 fuser，清场用 ss+kill（端口残留=过期编译产物假 ENOENT，必清）
set -e
cd "$(dirname "$0")"

kill_port() {
  local pids
  pids=$(ss -ltnp 2>/dev/null | grep 3212 | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u)
  [ -n "$pids" ] && kill $pids 2>/dev/null || true
  sleep 1
}

run_theme() {
  local t=$1
  kill_port
  JY_THEME=$t nohup npx wxa-runner dev ../../miniprogram --no-watch --setup ./setup-shots-$t.js -p 3212 > /tmp/wxa-$t.log 2>&1 &
  for i in $(seq 1 20); do grep -q 已启动 /tmp/wxa-$t.log && break; sleep 1; done
  grep -q 已启动 /tmp/wxa-$t.log || { echo "server not up, tail:"; tail -5 /tmp/wxa-$t.log; exit 1; }
  node shots.js $t
  # 防回滚闸：截图后立即跑同主题断言（对抗审查 P2：原先纯手工步骤，防回滚承诺落空）
  node check-colors.js $t
}

run_theme bamboo
run_theme ink
# run_theme paper  # 2026-12-13 #04：日光白已删

kill_port
echo "ALL THEMES DONE"
