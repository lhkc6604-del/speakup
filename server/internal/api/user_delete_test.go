package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/speakup/server/internal/store"
)

// 物理删除用户前必须先落盘快照（2026-12-16 tx 加固）：删除成功后快照文件存在、
// 可解析、且包含被删用户在 users/checkins 中的原始行；子表行清零。
func TestAdminUserDeleteSnapshot(t *testing.T) {
	env := newTestEnv(t)
	uid := env.userID

	now := store.NowUTC()
	if _, err := env.db.Exec(`INSERT INTO checkins (user_id, date, round_id, created_at) VALUES (?,?,NULL,?)`,
		uid, time.Now().Format("2006-01-02"), now); err != nil {
		t.Fatalf("insert checkin: %v", err)
	}
	if _, err := env.db.Exec(`INSERT INTO module_visits (user_id, module, visited_at) VALUES (?,?,?)`,
		uid, "topic", now); err != nil {
		t.Fatalf("insert module_visit: %v", err)
	}

	status, body := doAdminJSON(t, env, http.MethodDelete, fmt.Sprintf("/admin/api/users/%d", uid), nil)
	if status != http.StatusOK || body["ok"] != true {
		t.Fatalf("delete status = %d body = %v", status, body)
	}

	var n int
	if err := env.db.QueryRow(`SELECT COUNT(*) FROM users WHERE id=?`, uid).Scan(&n); err != nil || n != 0 {
		t.Fatalf("user rows after delete = %d err = %v", n, err)
	}
	if err := env.db.QueryRow(`SELECT COUNT(*) FROM checkins WHERE user_id=?`, uid).Scan(&n); err != nil || n != 0 {
		t.Fatalf("checkin rows after delete = %d err = %v", n, err)
	}

	snapDir := filepath.Join(filepath.Dir(env.audioDir), "deleted-users")
	entries, err := os.ReadDir(snapDir)
	if err != nil || len(entries) != 1 {
		t.Fatalf("snapshot dir entries = %d err = %v", len(entries), err)
	}
	raw, err := os.ReadFile(filepath.Join(snapDir, entries[0].Name()))
	if err != nil {
		t.Fatalf("read snapshot: %v", err)
	}
	var snap map[string]any
	if err := json.Unmarshal(raw, &snap); err != nil {
		t.Fatalf("snapshot not valid JSON: %v", err)
	}
	users, _ := snap["users"].([]any)
	if len(users) != 1 {
		t.Fatalf("snapshot users entries = %d", len(users))
	}
	checkins, _ := snap["checkins"].([]any)
	if len(checkins) != 1 {
		t.Fatalf("snapshot checkins entries = %d", len(checkins))
	}
}

// 删除不存在的用户返回 404，且不产生快照文件。
func TestAdminUserDeleteNotFound(t *testing.T) {
	env := newTestEnv(t)
	status, _ := doAdminJSON(t, env, http.MethodDelete, "/admin/api/users/99999", nil)
	if status != http.StatusNotFound {
		t.Fatalf("delete missing user status = %d", status)
	}
	snapDir := filepath.Join(filepath.Dir(env.audioDir), "deleted-users")
	if _, err := os.Stat(snapDir); !os.IsNotExist(err) {
		t.Fatalf("snapshot dir should not exist for missing user, err = %v", err)
	}
}
