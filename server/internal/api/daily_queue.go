package api

// 今日推荐「预取队列」——沉浸式滑动换题的服务端支撑（2026-12-13）
//
// 为什么需要它：
// 客户端滑动换题原本只能走 POST /v1/content/daily/swap，而该接口是「写」接口：
// 服务端随机抽题（ORDER BY RANDOM）→ 落 user_daily → 返回卡面。
// 客户端必须等这一整轮往返才拿到新题，用户看到的是「卡片飞出后空屏等待」。
//
// 现在的分工（与现有 swap 接口并存，不改它的语义）：
//   GET  /v1/content/daily/queue   只读预取：抽 N 道候选题返回，不动 user_daily
//   POST /v1/content/daily/commit  落库确认：客户端滑动确认后把队列头写进 user_daily
//   POST /v1/content/daily/swap    保持原样：点击「换一道题」按钮仍走它
//
// 为什么预取不落库（2026-12-11 审查 A3 的教训不能重犯）：
//   预取如果顺手写 user_daily，会导致
//     ① 首页卡面（GET /v1/home 读到的旧题）与服务端当前题不一致；
//     ② 从卡面进详情页再点「换一题」，服务端可能换回用户眼前这道题（墨菲 M37 实测）；
//     ③ 每次进首页都烧一次换题额度（服务端限流 10 次/分钟）。
//   所以这里严格「只读预取 + 显式确认落库」两段式。

import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"

	"github.com/speakup/server/internal/httpx"
	"github.com/speakup/server/internal/store"
)

// handleDailyQueue 处理 GET /v1/content/daily/queue?n=3
// 返回下一批候选题（只读，不落 user_daily）。
// excludeRef：当前正在展示的题，换题不能紧邻重复（与 swap 同口径）。
func (s *Server) handleDailyQueue(w http.ResponseWriter, r *http.Request, u *store.User) {
	if !s.queueLimiter.Allow(strconv.FormatInt(u.ID, 10)) {
		httpx.Error(w, http.StatusTooManyRequests, "rate_limited", "请求过于频繁，请稍后再试")
		return
	}
	n := 3
	if v, err := parsePositive(r.URL.Query().Get("n")); err == nil && v > 0 && v <= 5 {
		n = int(v)
	}
	var curRef int64
	// 当前题从 user_daily 读（只用于排除，不写）
	if err := s.db.QueryRow(`SELECT ref_id FROM user_daily WHERE user_id=? AND pick_date=?`,
		u.ID, store.Today()).Scan(&curRef); err != nil && !errors.Is(err, sql.ErrNoRows) {
		s.writeErr(w, err)
		return
	}
	queue, err := s.pickDailyQueue(curRef, n)
	if err != nil {
		s.writeErr(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"queue": queue})
}

// pickDailyQueue 从专属题池抽最多 n 道候选（排除 excludeRef），不写库。
// 与 pickFromDailyPool 同源（同一张 daily_pool 表），区别只在于「不落 user_daily」。
func (s *Server) pickDailyQueue(excludeRef int64, n int) ([]map[string]any, error) {
	// 连接池只有 1 条连接（SQLite 单写者），必须先把候选读进内存、关掉游标再逐个取卡面。
	rows, err := s.db.Query(`SELECT module, ref_id FROM daily_pool ORDER BY RANDOM()`)
	if err != nil {
		return nil, err
	}
	type poolItem struct {
		module string
		refID  int64
	}
	var cands []poolItem
	for rows.Next() {
		var it poolItem
		if err := rows.Scan(&it.module, &it.refID); err != nil {
			rows.Close()
			return nil, err
		}
		cands = append(cands, it)
	}
	if err := rows.Close(); err != nil {
		return nil, err
	}
	out := make([]map[string]any, 0, n)
	for _, it := range cands {
		if len(out) >= n {
			break
		}
		if excludeRef > 0 && it.refID == excludeRef {
			continue // 不紧邻重复（与 swap 同口径）
		}
		view := s.pickView(it.module, it.refID)
		if view == nil {
			continue // 已下架的池项跳过
		}
		out = append(out, view)
	}
	return out, nil
}

// handleDailyCommit 处理 POST /v1/content/daily/commit
// 客户端滑动确认后调用：把指定题落进 user_daily（换完保持到再次换题或次日）。
// 与 swap 的差别：commit 不抽题、不换题，只确认「用户已经看到并接受了这道题」。
func (s *Server) handleDailyCommit(w http.ResponseWriter, r *http.Request, u *store.User) {
	if !s.commitLimiter.Allow(strconv.FormatInt(u.ID, 10)) {
		httpx.Error(w, http.StatusTooManyRequests, "rate_limited", "操作过于频繁，请稍后再试")
		return
	}
	var body struct {
		Module string `json:"module"`
		ID     int64  `json:"id"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	module := body.Module
	if module != "topic" && module != "scene" && module != "story" {
		httpx.Error(w, http.StatusBadRequest, "bad_module", "题目类型不对")
		return
	}
	if body.ID <= 0 {
		httpx.Error(w, http.StatusBadRequest, "bad_id", "题目编号不对")
		return
	}
	// 必须是专属题池里的题（commit 只确认队列题，不接受任意题目 id）
	var n int
	if err := s.db.QueryRow(`SELECT COUNT(1) FROM daily_pool WHERE module=? AND ref_id=?`,
		module, body.ID).Scan(&n); err != nil {
		s.writeErr(w, err)
		return
	}
	if n == 0 {
		httpx.Error(w, http.StatusBadRequest, "not_in_pool", "这道题不在今日推荐题库里")
		return
	}
	// 必须是已上架的（题目在滑动后可能被管理员下架）
	view := s.pickView(module, body.ID)
	if view == nil {
		httpx.Error(w, http.StatusNotFound, "topic_not_found", "这道题已经没有了，稍后再试")
		return
	}
	if err := s.upsertUserDaily(u.ID, store.Today(), module, body.ID); err != nil {
		s.writeErr(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"ok": true, "daily": view})
}
