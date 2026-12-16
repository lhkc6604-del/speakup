package store

import (
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"testing"
)

// openRawStoreDB 与 store.Open 同 DSN 开原始连接（测试手工控制迁移版本用）。
func openRawStoreDB(dir string) (*sql.DB, error) {
	dsn := "file:" + filepath.Join(dir, "speakup.db") +
		"?_pragma=busy_timeout(15000)" +
		"&_pragma=journal_mode(WAL)" +
		"&_pragma=foreign_keys(1)" +
		"&_txlock=immediate"
	return sql.Open("sqlite", dsn)
}

// 审查轮1 P1-1：双端池一致性固化——Go 池与 admin.js 下拉池同序同值。
// 漂移后果：管理员选中的图标保存时被 400 拒绝（或旧版被静默重摇）。
func TestStoryEmojiPoolMatchesAdminJS(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "..", "web", "admin", "admin.js"))
	if err != nil {
		t.Fatalf("read admin.js: %v", err)
	}
	re := regexp.MustCompile(`STORY_EMOJIS\s*=\s*\[([^\]]*)\]`)
	m := re.FindStringSubmatch(string(data))
	if m == nil {
		t.Fatalf("STORY_EMOJIS not found in admin.js")
	}
	strRe := regexp.MustCompile(`'([^']*)'`)
	pairs := strRe.FindAllStringSubmatch(m[1], -1)
	if len(pairs) != len(StoryEmojiPool) {
		t.Fatalf("pool size drift: go=%d admin.js=%d (%q)", len(StoryEmojiPool), len(pairs), m[1])
	}
	for i, p := range pairs {
		if p[1] != StoryEmojiPool[i] {
			t.Fatalf("pool drift at %d: go=%q admin.js=%q", i, StoryEmojiPool[i], p[1])
		}
	}
}

// 审查轮1 P1-1/P2-5：归一语义收紧——空/缺失随机，池外非空与非法类型报错。
func TestNormalizeStoryEmojiStrict(t *testing.T) {
	// 池内值原样透传（容忍首尾空白与 VS16 变体符）
	for _, e := range StoryEmojiPool {
		got, err := NormalizeStoryEmoji(e)
		if err != nil || got != e {
			t.Fatalf("pool emoji %q passthrough got %q err %v", e, got, err)
		}
	}
	vs16 := string([]byte{0xEF, 0xB8, 0x8F}) // U+FE0F
	got, err := NormalizeStoryEmoji(" 🌧" + vs16 + " ")
	if err != nil || got != "🌧" {
		t.Fatalf("vs16/space tolerant match: got %q err %v", got, err)
	}
	// 空/空白/缺失 → 随机落池
	for _, raw := range []any{"", "   ", nil} {
		got, err := NormalizeStoryEmoji(raw)
		if err != nil {
			t.Fatalf("NormalizeStoryEmoji(%v) unexpected err: %v", raw, err)
		}
		if !containsPoolEmoji(got) {
			t.Fatalf("NormalizeStoryEmoji(%v) = %q, not in pool", raw, got)
		}
	}
	// 池外非空字符串/非法类型 → ErrBadEmoji
	for _, raw := range []any{"🐱", "🌸🐱", 123, true, []string{"🌸"}, 1.5} {
		got, err := NormalizeStoryEmoji(raw)
		if err == nil || !errors.Is(err, ErrBadEmoji) {
			t.Fatalf("NormalizeStoryEmoji(%v) want ErrBadEmoji, got %q err %v", raw, got, err)
		}
	}
	// RandomStoryEmoji 恒落池
	for i := 0; i < 50; i++ {
		if !containsPoolEmoji(RandomStoryEmoji()) {
			t.Fatalf("RandomStoryEmoji out of pool")
		}
	}
}

// 审查轮1 P2-6-1：v15 老库（带存量 stories、无 emoji 列）→ 升级 → 存量补齐。
func TestStoryEmojiUpgradeFromV15(t *testing.T) {
	dir := t.TempDir()
	// 手工把库升到 v15（跑迁移链前 15 条）
	db, err := openRawStoreDB(dir)
	if err != nil {
		t.Fatalf("open raw: %v", err)
	}
	for v := 0; v < 15; v++ {
		if err := applyMigration(db, v+1, migrations[v]); err != nil {
			t.Fatalf("migrate to v%d: %v", v+1, err)
		}
	}
	for i := 0; i < 20; i++ {
		if _, err := db.Exec(`INSERT INTO stories (title, content, created_at) VALUES (?, ?, ?)`,
			"存量"+strconv.Itoa(i), `["段落"]`, NowUTC()); err != nil {
			t.Fatalf("insert legacy story: %v", err)
		}
	}
	db.Close()

	// 正常 Open：应跑 v16 迁移 + backfill
	db2, err := Open(dir)
	if err != nil {
		t.Fatalf("Open upgrade: %v", err)
	}
	defer db2.Close()
	rows, err := db2.Query(`SELECT emoji FROM stories`)
	if err != nil {
		t.Fatalf("select emoji: %v", err)
	}
	defer rows.Close()
	distinct := map[string]int{}
	total := 0
	for rows.Next() {
		var e string
		if err := rows.Scan(&e); err != nil {
			t.Fatalf("scan: %v", err)
		}
		total++
		if !containsPoolEmoji(e) {
			t.Fatalf("emoji %q not in pool", e)
		}
		distinct[e]++
	}
	if total != 20 {
		t.Fatalf("total = %d, want 20", total)
	}
	if len(distinct) < 3 {
		t.Fatalf("upgrade backfill degenerate: only %d distinct over 20 rows", len(distinct))
	}
}
