package store

import (
	"testing"
)

func containsPoolEmoji(s string) bool {
	for _, e := range StoryEmojiPool {
		if s == e {
			return true
		}
	}
	return false
}

func TestNormalizeStoryEmoji(t *testing.T) {
	// 池内值原样透传
	for _, e := range StoryEmojiPool {
		if got := NormalizeStoryEmoji(e); got != e {
			t.Fatalf("pool emoji %q passthrough got %q", e, got)
		}
	}
	// 空串/缺失/非法值一律随机落入池内
	for _, raw := range []any{"", "🐱", nil, 123, true, []string{"🌸"}} {
		got := NormalizeStoryEmoji(raw)
		if !containsPoolEmoji(got) {
			t.Fatalf("NormalizeStoryEmoji(%v) = %q, not in pool", raw, got)
		}
	}
}

func TestStoryEmojiColumnAndBackfill(t *testing.T) {
	dir := t.TempDir()
	db, err := Open(dir)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer db.Close()

	// v16 迁移生效：stories.emoji 列存在
	var cols int
	if err := db.QueryRow(`SELECT COUNT(1) FROM pragma_table_info('stories') WHERE name='emoji'`).Scan(&cols); err != nil {
		t.Fatalf("pragma: %v", err)
	}
	if cols != 1 {
		t.Fatalf("stories.emoji column missing")
	}

	// 造 60 条空图标存量
	for i := 0; i < 60; i++ {
		if _, err := db.Exec(`INSERT INTO stories (title, content, created_at) VALUES (?, ?, ?)`,
			"故事", `["段落"]`, NowUTC()); err != nil {
			t.Fatalf("insert story: %v", err)
		}
	}
	if err := BackfillStoryEmoji(db); err != nil {
		t.Fatalf("BackfillStoryEmoji: %v", err)
	}

	rows, err := db.Query(`SELECT emoji FROM stories`)
	if err != nil {
		t.Fatalf("select: %v", err)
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
	if err := rows.Err(); err != nil {
		t.Fatalf("rows: %v", err)
	}
	if total != 60 {
		t.Fatalf("total = %d, want 60", total)
	}
	// 60 行 × 15 池全同值概率 (1/15)^59 ≈ 0：出现即说明退化为整表同值
	if len(distinct) < 5 {
		t.Fatalf("per-row randomness broken: only %d distinct over 60 rows: %v", len(distinct), distinct)
	}

	// 幂等：补跑一次值不变
	first := map[int64]string{}
	idRows, err := db.Query(`SELECT id, emoji FROM stories ORDER BY id`)
	if err != nil {
		t.Fatalf("select ids: %v", err)
	}
	for idRows.Next() {
		var id int64
		var e string
		if err := idRows.Scan(&id, &e); err != nil {
			t.Fatalf("scan id: %v", err)
		}
		first[id] = e
	}
	idRows.Close()
	if err := BackfillStoryEmoji(db); err != nil {
		t.Fatalf("second BackfillStoryEmoji: %v", err)
	}
	for id, want := range first {
		var got string
		if err := db.QueryRow(`SELECT emoji FROM stories WHERE id=?`, id).Scan(&got); err != nil {
			t.Fatalf("recheck id %d: %v", id, err)
		}
		if got != want {
			t.Fatalf("backfill not idempotent: id %d %q → %q", id, want, got)
		}
	}
}
