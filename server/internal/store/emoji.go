package store

import (
	"database/sql"
	"math/rand"
)

// StoryEmojiPool 复述总结阅读页倒计时左侧小图标池（2026-12-16 龙哥需求：
// 上传时随机分配、落库固定，后台可手改）。书本 不入池，保留为
// 自选材料等「无专属图标」场景的兜底语义。
// 与 admin.js 的 STORY_EMOJIS 同序同值，改一处必须同步另一处。
var StoryEmojiPool = []string{
	"🌸", "🐴", "🐢", "🦊", "🐺", "🐦", "🐟", "🌳", "🏮", "🌉",
	"🌧", "⛰", "🌊", "🐇", "🚶",
}

// RandomStoryEmoji 随机取一个池内图标。
func RandomStoryEmoji() string { return StoryEmojiPool[rand.Intn(len(StoryEmojiPool))] }

// NormalizeStoryEmoji 把请求里的 emoji 值归一：池内值原样返回；
// 其余（空串/缺失/非法值）一律随机分配。raw 来自 JSON 解码的 any。
func NormalizeStoryEmoji(raw any) string {
	if s, ok := raw.(string); ok {
		for _, e := range StoryEmojiPool {
			if s == e {
				return s
			}
		}
	}
	return RandomStoryEmoji()
}

// BackfillStoryEmoji 给存量故事一次性随机补齐图标（幂等：只处理 emoji 为空的行）。
// 2026-12-16 图标需求：存量随机补齐，新题写入时由 API 层随机分配。
func BackfillStoryEmoji(db *sql.DB) error {
	rows, err := db.Query(`SELECT id FROM stories WHERE COALESCE(emoji,'')=''`)
	if err != nil {
		return err
	}
	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, id := range ids {
		if _, err := db.Exec(`UPDATE stories SET emoji=? WHERE id=?`, RandomStoryEmoji(), id); err != nil {
			return err
		}
	}
	return nil
}
