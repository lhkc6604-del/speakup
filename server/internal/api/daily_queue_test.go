package api

// 今日推荐预取队列接口单测（2026-12-13）
//
// 覆盖两条红线：
//   ① GET /v1/content/daily/queue 只读预取 —— 不能动 user_daily
//      （12-11 审查 A3：预取即落库会让首页卡面与服务端当前题不一致，并烧换题额度）
//   ② POST /v1/content/daily/commit 只接受专属题池里仍上架的题

import (
	"net/http"
	"testing"

	"github.com/speakup/server/internal/store"
)

// poolTopic 插一题并入今日推荐专属池，返回题目 id。
func poolTopic(t *testing.T, env *testEnv, title string, enabled int) int64 {
	t.Helper()
	res, err := env.db.Exec(`INSERT INTO topics (title, body, tags, enabled, sort, created_at)
		VALUES (?, ?, '', ?, 0, ?)`, title, "用于预取队列单测的题干正文，凑足一些字数。", enabled, store.NowUTC())
	if err != nil {
		t.Fatalf("insert topic %s: %v", title, err)
	}
	id, _ := res.LastInsertId()
	if _, err := env.db.Exec(`INSERT INTO daily_pool (module, ref_id, note, created_at) VALUES ('topic', ?, '', ?)`,
		id, store.NowUTC()); err != nil {
		t.Fatalf("insert daily_pool %d: %v", id, err)
	}
	return id
}

// userDailyRef 读用户当天 user_daily 的 ref_id（0 = 没有记录）。
func userDailyRef(t *testing.T, env *testEnv, userID int64) int64 {
	t.Helper()
	var ref int64
	err := env.db.QueryRow(`SELECT ref_id FROM user_daily WHERE user_id=? AND pick_date=?`,
		userID, store.Today()).Scan(&ref)
	if err != nil {
		return 0
	}
	return ref
}

// TestDailyQueueIsReadOnly：预取不能落库，也不能换掉当前题。
func TestDailyQueueIsReadOnly(t *testing.T) {
	env := newTestEnv(t)
	user, token := seedUser(t, env)

	// 题池里放 4 道题
	for i := 0; i < 4; i++ {
		poolTopic(t, env, "队列题"+string(rune('A'+i)), 1)
	}
	// 先 commit 一道，让 user_daily 有一道当前题
	cur := poolTopic(t, env, "当前题", 1)
	status, body := doJSON(t, http.MethodPost, env.srv.URL+"/v1/content/daily/commit", token,
		map[string]any{"module": "topic", "id": cur})
	if status != http.StatusOK {
		t.Fatalf("commit 当前题: %d %v", status, body)
	}
	if got := userDailyRef(t, env, user.ID); got != cur {
		t.Fatalf("commit 后 user_daily.ref_id = %d，期望 %d", got, cur)
	}

	// 预取：应返回若干题，且不含当前题
	status, body = doJSON(t, http.MethodGet, env.srv.URL+"/v1/content/daily/queue?n=3", token, nil)
	if status != http.StatusOK {
		t.Fatalf("queue: %d %v", status, body)
	}
	queue, _ := body["queue"].([]any)
	if len(queue) == 0 {
		t.Fatalf("queue 应返回候选题，实际为空")
	}
	for _, it := range queue {
		m := it.(map[string]any)
		if int64(m["id"].(float64)) == cur {
			t.Fatalf("queue 不应包含当前题 %d", cur)
		}
	}

	// 关键断言：预取后 user_daily 不能变（只读）
	if got := userDailyRef(t, env, user.ID); got != cur {
		t.Fatalf("预取后 user_daily.ref_id = %d，期望仍是 %d（预取必须只读）", got, cur)
	}
}

// TestDailyQueueExcludesCurrent：预取不返回当前题。
func TestDailyQueueExcludesCurrent(t *testing.T) {
	env := newTestEnv(t)
	_, token := seedUser(t, env)
	cur := poolTopic(t, env, "当前题", 1)
	for i := 0; i < 3; i++ {
		poolTopic(t, env, "其它题"+string(rune('A'+i)), 1)
	}
	if _, body := doJSON(t, http.MethodPost, env.srv.URL+"/v1/content/daily/commit", token,
		map[string]any{"module": "topic", "id": cur}); body["ok"] != true {
		t.Fatalf("commit 失败: %v", body)
	}
	_, body := doJSON(t, http.MethodGet, env.srv.URL+"/v1/content/daily/queue?n=5", token, nil)
	for _, it := range body["queue"].([]any) {
		if int64(it.(map[string]any)["id"].(float64)) == cur {
			t.Fatalf("queue 含当前题 %d", cur)
		}
	}
}

// TestDailyCommitOnlyPooledAndLive：commit 只接受题池里仍上架的题。
func TestDailyCommitOnlyPooledAndLive(t *testing.T) {
	env := newTestEnv(t)
	user, token := seedUser(t, env)

	// 不在池里的题 → 拒绝
	var offPool int64
	res, err := env.db.Exec(`INSERT INTO topics (title, body, tags, enabled, sort, created_at)
		VALUES (?, ?, '', 1, 0, ?)`, "池外题", "用于验证 commit 拒绝池外题目的正文。", store.NowUTC())
	if err != nil {
		t.Fatalf("insert: %v", err)
	}
	offPool, _ = res.LastInsertId()
	status, _ := doJSON(t, http.MethodPost, env.srv.URL+"/v1/content/daily/commit", token,
		map[string]any{"module": "topic", "id": offPool})
	if status != http.StatusBadRequest {
		t.Fatalf("commit 池外题应 400，实际 %d", status)
	}
	if got := userDailyRef(t, env, user.ID); got != 0 {
		t.Fatalf("被拒的 commit 不应写库，user_daily.ref_id = %d", got)
	}

	// 在池里但已下架 → 拒绝
	off := poolTopic(t, env, "已下架题", 0)
	status, _ = doJSON(t, http.MethodPost, env.srv.URL+"/v1/content/daily/commit", token,
		map[string]any{"module": "topic", "id": off})
	if status != http.StatusNotFound && status != http.StatusBadRequest {
		t.Fatalf("commit 已下架题应 404/400，实际 %d", status)
	}

	// 在池里且上架 → 接受并落库
	live := poolTopic(t, env, "在架题", 1)
	status, body := doJSON(t, http.MethodPost, env.srv.URL+"/v1/content/daily/commit", token,
		map[string]any{"module": "topic", "id": live})
	if status != http.StatusOK {
		t.Fatalf("commit 在架题: %d %v", status, body)
	}
	if body["ok"] != true {
		t.Fatalf("commit 应返回 ok=true: %v", body)
	}
	if got := userDailyRef(t, env, user.ID); got != live {
		t.Fatalf("commit 后 user_daily.ref_id = %d，期望 %d", got, live)
	}
}

// TestDailyQueueAuthRequired：未登录拿不到队列。
func TestDailyQueueAuthRequired(t *testing.T) {
	env := newTestEnv(t)
	status, _ := doJSON(t, http.MethodGet, env.srv.URL+"/v1/content/daily/queue", "", nil)
	if status != http.StatusUnauthorized {
		t.Fatalf("未登录访问 queue 应 401，实际 %d", status)
	}
	status, _ = doJSON(t, http.MethodPost, env.srv.URL+"/v1/content/daily/commit", "",
		map[string]any{"module": "topic", "id": 1})
	if status != http.StatusUnauthorized {
		t.Fatalf("未登录 commit 应 401，实际 %d", status)
	}
}
