package api

import (
	"net/http"
	"strconv"
	"testing"

	"github.com/speakup/server/internal/store"
)

func poolContains(e string) bool {
	for _, x := range store.StoryEmojiPool {
		if x == e {
			return true
		}
	}
	return false
}

func storyEmojiByID(t *testing.T, env *testEnv, id int64) string {
	t.Helper()
	var e string
	if err := env.db.QueryRow(`SELECT COALESCE(emoji,'') FROM stories WHERE id=?`, id).Scan(&e); err != nil {
		t.Fatalf("query story %d emoji: %v", id, err)
	}
	return e
}

func firstStoryCategory(t *testing.T, env *testEnv) int64 {
	t.Helper()
	var id int64
	if err := env.db.QueryRow(`SELECT id FROM categories WHERE module='story' ORDER BY sort LIMIT 1`).Scan(&id); err != nil {
		t.Fatalf("story category: %v", err)
	}
	return id
}

// 需求（2026-12-16）：上传时随机分配小图标——页内快发/批量导入/通用新建三条写入路径全部落图标。
func TestStoryEmojiAssignedOnCreate(t *testing.T) {
	env := newTestEnv(t)
	catID := firstStoryCategory(t, env)

	// ① 页内快发（不带 emoji → 随机）
	status, body := doAdminJSON(t, env, http.MethodPost, "/admin/api/stories/publish", map[string]any{
		"title": "快发故事", "content": []string{"第一段"}, "questions": []string{"要点"}, "category_id": catID,
	})
	if status != http.StatusOK {
		t.Fatalf("quick publish status=%d body=%v", status, body)
	}
	id := int64(body["id"].(float64))
	if e := storyEmojiByID(t, env, id); !poolContains(e) {
		t.Fatalf("quick publish emoji %q not in pool", e)
	}

	// ② 批量导入（不带 emoji → 随机）
	status, body = doAdminJSON(t, env, http.MethodPost, "/admin/api/stories/batch-publish", map[string]any{
		"items": []map[string]any{{"title": "批量故事", "content": []string{"段落"}, "category_id": catID}},
	})
	if status != http.StatusOK {
		t.Fatalf("batch publish status=%d body=%v", status, body)
	}
	if n := int(body["created"].(float64)); n != 1 {
		t.Fatalf("batch created = %d body=%v", n, body)
	}
	var bid int64
	if err := env.db.QueryRow(`SELECT id FROM stories WHERE title='批量故事'`).Scan(&bid); err != nil {
		t.Fatalf("query batch story: %v", err)
	}
	if e := storyEmojiByID(t, env, bid); !poolContains(e) {
		t.Fatalf("batch publish emoji %q not in pool", e)
	}

	// ③ 通用新建（POST /admin/api/stories，不带 emoji → 随机）
	status, body = doAdminJSON(t, env, http.MethodPost, "/admin/api/stories", map[string]any{
		"title": "通用故事", "content": []string{"段落"}, "questions": []string{"要点"}, "category_id": catID,
	})
	if status != http.StatusOK {
		t.Fatalf("generic create status=%d body=%v", status, body)
	}
	gid := int64(body["id"].(float64))
	if e := storyEmojiByID(t, env, gid); !poolContains(e) {
		t.Fatalf("generic create emoji %q not in pool", e)
	}

	// C 端故事详情返回 emoji（小程序 story-detail 用）
	status, body = doJSON(t, http.MethodGet, env.srv.URL+"/v1/stories/"+strconv.FormatInt(id, 10), env.token, nil)
	if status != http.StatusOK {
		t.Fatalf("get story status=%d body=%v", status, body)
	}
	st := body["story"].(map[string]any)
	if e, _ := st["emoji"].(string); !poolContains(e) {
		t.Fatalf("C-end story emoji %q not in pool", e)
	}
}

// 编辑语义：指定池内值改值；空串=「随机」重新摇；不携带=保持原值（列表开关等局部更新不重摇）。
func TestStoryEmojiUpdateSemantics(t *testing.T) {
	env := newTestEnv(t)
	catID := firstStoryCategory(t, env)

	status, body := doAdminJSON(t, env, http.MethodPost, "/admin/api/stories/publish", map[string]any{
		"title": "语义故事", "content": []string{"段落"}, "category_id": catID,
	})
	if status != http.StatusOK {
		t.Fatalf("publish status=%d body=%v", status, body)
	}
	id := int64(body["id"].(float64))

	// 指定 🐴
	status, body = doAdminJSON(t, env, http.MethodPut, "/admin/api/stories/publish", map[string]any{
		"id": id, "title": "语义故事", "content": []string{"段落"}, "category_id": catID, "emoji": "🐴",
	})
	if status != http.StatusOK {
		t.Fatalf("put emoji status=%d body=%v", status, body)
	}
	if e := storyEmojiByID(t, env, id); e != "🐴" {
		t.Fatalf("explicit emoji = %q, want 🐴", e)
	}

	// 不带 emoji 的局部更新：保持 🐴 不重摇
	status, body = doAdminJSON(t, env, http.MethodPut, "/admin/api/stories/publish", map[string]any{
		"id": id, "title": "语义故事2", "content": []string{"段落"}, "category_id": catID,
	})
	if status != http.StatusOK {
		t.Fatalf("put without emoji status=%d body=%v", status, body)
	}
	if e := storyEmojiByID(t, env, id); e != "🐴" {
		t.Fatalf("absent emoji clobbered: %q, want 🐴", e)
	}

	// 空串 = 选「随机」：重新摇且落池内
	status, body = doAdminJSON(t, env, http.MethodPut, "/admin/api/stories/publish", map[string]any{
		"id": id, "title": "语义故事", "content": []string{"段落"}, "category_id": catID, "emoji": "",
	})
	if status != http.StatusOK {
		t.Fatalf("put empty emoji status=%d body=%v", status, body)
	}
	if e := storyEmojiByID(t, env, id); !poolContains(e) {
		t.Fatalf("empty emoji → random %q not in pool", e)
	}

	// 审查轮1 P2-6-2：通用 PUT 路径补齐语义回归——
	// 空=重摇、池内改值生效、池外 400 bad_emoji、非法类型 400。
	before := storyEmojiByID(t, env, id)
	status, body = doAdminJSON(t, env, http.MethodPut, "/admin/api/stories/"+strconv.FormatInt(id, 10), map[string]any{
		"enabled": 0,
	})
	if status != http.StatusOK {
		t.Fatalf("partial put status=%d body=%v", status, body)
	}
	if e := storyEmojiByID(t, env, id); e != before {
		t.Fatalf("partial update changed emoji: %q → %q", before, e)
	}

	// 通用 PUT 空串 = 「随机」重摇
	status, body = doAdminJSON(t, env, http.MethodPut, "/admin/api/stories/"+strconv.FormatInt(id, 10), map[string]any{
		"emoji": "",
	})
	if status != http.StatusOK {
		t.Fatalf("generic put empty emoji status=%d body=%v", status, body)
	}
	if e := storyEmojiByID(t, env, id); !poolContains(e) {
		t.Fatalf("generic put empty emoji → %q not in pool", e)
	}

	// 通用 PUT 池内改值生效
	status, body = doAdminJSON(t, env, http.MethodPut, "/admin/api/stories/"+strconv.FormatInt(id, 10), map[string]any{
		"emoji": "🌳",
	})
	if status != http.StatusOK {
		t.Fatalf("generic put explicit emoji status=%d body=%v", status, body)
	}
	if e := storyEmojiByID(t, env, id); e != "🌳" {
		t.Fatalf("generic put explicit emoji = %q, want 🌳", e)
	}

	// 通用 PUT 池外非空值 → 400 bad_emoji（原静默重摇吞掉管理员指定值）
	status, body = doAdminJSON(t, env, http.MethodPut, "/admin/api/stories/"+strconv.FormatInt(id, 10), map[string]any{
		"emoji": "🐱",
	})
	if status != http.StatusBadRequest {
		t.Fatalf("generic put out-of-pool emoji status=%d body=%v, want 400", status, body)
	}
	if e := storyEmojiByID(t, env, id); e != "🌳" {
		t.Fatalf("rejected put must keep old emoji: %q, want 🌳", e)
	}

	// 快发 PUT 池外值 → 400
	status, body = doAdminJSON(t, env, http.MethodPut, "/admin/api/stories/publish", map[string]any{
		"id": id, "title": "语义故事", "content": []string{"段落"}, "category_id": catID, "emoji": "🦁",
	})
	if status != http.StatusBadRequest {
		t.Fatalf("quick put out-of-pool emoji status=%d body=%v, want 400", status, body)
	}

	// 批量导入：显式池值生效 + 池外值行级 failed
	status, body = doAdminJSON(t, env, http.MethodPost, "/admin/api/stories/batch-publish", map[string]any{
		"items": []map[string]any{
			{"title": "批量显式图标", "content": []string{"段落"}, "category_id": catID, "emoji": "🐺"},
			{"title": "批量非法图标", "content": []string{"段落"}, "category_id": catID, "emoji": "🐱"},
		},
	})
	if status != http.StatusOK {
		t.Fatalf("batch publish status=%d body=%v", status, body)
	}
	if n := int(body["created"].(float64)); n != 1 {
		t.Fatalf("batch created = %d body=%v, want 1", n, body)
	}
	if f, ok := body["failed"].([]any); !ok || len(f) != 1 {
		t.Fatalf("batch failed rows = %v, want 1 row", body["failed"])
	}
	var eid int64
	if err := env.db.QueryRow(`SELECT id FROM stories WHERE title='批量显式图标'`).Scan(&eid); err != nil {
		t.Fatalf("query explicit batch story: %v", err)
	}
	if e := storyEmojiByID(t, env, eid); e != "🐺" {
		t.Fatalf("batch explicit emoji = %q, want 🐺", e)
	}

	// 复制题目继承原图标（审查轮1 P2-2：副本=原图快照口径，行为固化）
	status, body = doAdminJSON(t, env, http.MethodPost, "/admin/api/stories/"+strconv.FormatInt(eid, 10)+"/copy", nil)
	if status != http.StatusOK && status != http.StatusCreated {
		t.Fatalf("copy story status=%d body=%v", status, body)
	}
	cid := int64(body["id"].(float64))
	if e := storyEmojiByID(t, env, cid); e != "🐺" {
		t.Fatalf("copied story emoji = %q, want 🐺 (snapshot semantics)", e)
	}
}
