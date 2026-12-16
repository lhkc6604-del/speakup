package store

import (
	"database/sql"
	"errors"
	"fmt"
	"math/rand"
	"strings"
)

// StoryEmojiPool 复述总结阅读页倒计时左侧小图标池（2026-12-16 龙哥需求：
// 上传时随机分配、落库固定，后台可手改）。书本 不入池，保留为
// 自选材料等「无专属图标」场景的兜底语义。
// 与 admin.js 的 STORY_EMOJIS 同序同值，改一处必须同步另一处
// （TestStoryEmojiPoolMatchesAdminJS 已把双端一致性固化为测试）。
var StoryEmojiPool = []string{
	"🌸", "🐴", "🐢", "🦊", "🐺", "🐦", "🐟", "🌳", "🏮", "🌉",
	"🌧", "⛰", "🌊", "🐇", "🚶",
}

// ErrBadEmoji 审查轮1 P1-1（2026-12-17）：池外非空值/非法类型不再静默重摇。
// 旧逻辑把「管理员明确选中的值被吞掉并随机替换」静默处理，漂移与误配零线索；
// 现在返回该哨兵错误，API 层统一翻译为 400 bad_emoji。
var ErrBadEmoji = errors.New("bad emoji")

// RandomStoryEmoji 随机取一个池内图标。
func RandomStoryEmoji() string { return StoryEmojiPool[rand.Intn(len(StoryEmojiPool))] }

// NormalizeStoryEmoji 把请求里的 emoji 值归一（raw 来自 JSON 解码的 any）：
//   - 缺失/nil、空白串 → 随机分配（保留「空 = 随机重摇」产品语义）
//   - 池内值（容忍首尾空白与 VS16 变体选择符差异）→ 返回池内规范值
//   - 池外非空字符串、非字符串类型 → ErrBadEmoji（不再静默重摇）
func NormalizeStoryEmoji(raw any) (string, error) {
	s, ok := raw.(string)
	if !ok {
		if raw == nil {
			return RandomStoryEmoji(), nil
		}
		return "", fmt.Errorf("%w: emoji 必须是字符串，收到 %T", ErrBadEmoji, raw)
	}
	s = strings.TrimSpace(s)
	if s == "" {
		return RandomStoryEmoji(), nil
	}
	s = strings.ReplaceAll(s, "\uFE0F", "") // 剥变体选择符：容错粘贴/接口直调差异
	for _, e := range StoryEmojiPool {
		if s == e {
			return e, nil
		}
	}
	return "", fmt.Errorf("%w: %q 不在可选图标池内", ErrBadEmoji, s)
}

// BackfillStoryEmoji 给存量故事一次性随机补齐图标（幂等：只处理 emoji 为空的行）。
// 审查轮1 P2-1（2026-12-17）：收集+补齐包进单事务（DSN _txlock=immediate 天然防
// 多写者交叠）——两个进程同时 Open 同库不再各摇一版相互覆盖已展示过的图标。
func BackfillStoryEmoji(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback() // Commit 成功后为 no-op（ErrTxDone 被忽略）

	rows, err := tx.Query(`SELECT id FROM stories WHERE COALESCE(emoji,'')=''`)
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
		if _, err := tx.Exec(`UPDATE stories SET emoji=? WHERE id=?`, RandomStoryEmoji(), id); err != nil {
			return err
		}
	}
	return tx.Commit()
}
