package api

// 批B（2026-12-16）：内容型公开端点 + 后台编辑三卡 API。
//   - GET  /v1/app-config        公开：界面文案 override + 当前公告（停用返回 null）
//   - GET  /v1/agreements        公开：三份协议全文（agreement 页按需拉取）
//   - GET  /admin/api/app-content        后台总读（三卡回显）
//   - PUT  /admin/api/ui-copy            后台界面文案（整体 JSON 覆盖）
//   - PUT  /admin/api/agreements         后台三份协议（省略字段不覆盖）
//   - PUT  /admin/api/announcement       后台公告；启用即 bump version（客户端按版本号去重）
// 内容型键读库不进 snapshot 缓存：低频公开接口，SQLite 本地读开销可忽略，
// 且后台 PUT 后下一个请求即生效，无缓存一致性问题。

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"time"

	"github.com/speakup/server/internal/httpx"
	"github.com/speakup/server/internal/settings"
	"github.com/speakup/server/internal/store"
)

// settingRaw reads a content key; a missing row resolves to "" (callers fall
// back to their own defaults instead of failing the endpoint).
func settingRaw(db *sql.DB, key string) string {
	var v string
	if err := db.QueryRow(`SELECT value FROM settings WHERE key=?`, key).Scan(&v); err != nil {
		return ""
	}
	return v
}

// settingObj parses a content key as a JSON object; parse failure → nil.
func settingObj(raw string) map[string]any {
	if raw == "" {
		return nil
	}
	var out map[string]any
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil
	}
	return out
}

// announcementView mirrors the settings announcement JSON shape.
type announcementView struct {
	Version int64  `json:"version"`
	Title   string `json:"title"`
	Body    string `json:"body"`
	Enabled bool   `json:"enabled"`
}

func parseAnnouncement(raw string) *announcementView {
	if raw == "" {
		return nil
	}
	var a announcementView
	if err := json.Unmarshal([]byte(raw), &a); err != nil {
		return nil
	}
	return &a
}

// handleAppConfig serves GET /v1/app-config (公开，无鉴权——未登录用户也要
// 渲染弹卡文案与公告). announcement 停用时返回 null，客户端不弹。
func (s *Server) handleAppConfig(w http.ResponseWriter, r *http.Request) {
	resp := map[string]any{
		"ui_copy": settingObj(settingRaw(s.db, settings.KeyUiCopy)),
	}
	if a := parseAnnouncement(settingRaw(s.db, settings.KeyAnnouncement)); a != nil && a.Enabled {
		resp["announcement"] = a
	} else {
		resp["announcement"] = nil
	}
	httpx.WriteJSON(w, http.StatusOK, resp)
}

// handleAgreements serves GET /v1/agreements (公开，agreement 页 onLoad 拉取).
func (s *Server) handleAgreements(w http.ResponseWriter, r *http.Request) {
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"privacy":        settingRaw(s.db, settings.KeyAgreementPrivacy),
		"user_agreement": settingRaw(s.db, settings.KeyAgreementUser),
		"voice":          settingRaw(s.db, settings.KeyAgreementVoice),
		"updated_at":     settingRaw(s.db, settings.KeyAgreementsUpdateAt),
	})
}

// ---- 后台三卡 API ----

// handleAdminAppContentGet serves GET /admin/api/app-content（三卡一起回显）.
func (s *Server) handleAdminAppContentGet(w http.ResponseWriter, r *http.Request) {
	ann := parseAnnouncement(settingRaw(s.db, settings.KeyAnnouncement))
	if ann == nil {
		ann = &announcementView{}
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"ui_copy": settingObj(settingRaw(s.db, settings.KeyUiCopy)),
		"agreements": map[string]any{
			"privacy":    settingRaw(s.db, settings.KeyAgreementPrivacy),
			"user":       settingRaw(s.db, settings.KeyAgreementUser),
			"voice":      settingRaw(s.db, settings.KeyAgreementVoice),
			"updated_at": settingRaw(s.db, settings.KeyAgreementsUpdateAt),
		},
		"announcement": ann,
	})
}

// handleAdminUiCopyPut serves PUT /admin/api/ui-copy. Body: {"ui_copy": {...}}.
// 整体覆盖（表单一次性收集所有分组输入框后提交）；值必须为 JSON 对象。
func (s *Server) handleAdminUiCopyPut(w http.ResponseWriter, r *http.Request) {
	var req struct {
		UiCopy map[string]any `json:"ui_copy"`
	}
	if !decodeBody(w, r, &req) {
		return
	}
	if req.UiCopy == nil {
		httpx.Error(w, http.StatusBadRequest, "bad_request", "ui_copy 需为 JSON 对象")
		return
	}
	blob, err := json.Marshal(req.UiCopy)
	if err != nil {
		httpx.Error(w, http.StatusBadRequest, "bad_request", "ui_copy 序列化失败")
		return
	}
	if err := settings.Set(s.db, settings.KeyUiCopy, string(blob)); err != nil {
		s.writeErr(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"ok": true, "ui_copy": req.UiCopy})
}

// handleAdminAgreementsPut serves PUT /admin/api/agreements.
// Body: {"privacy"?, "user"?, "voice"?}——省略字段不覆盖；任一写入即刷新 updated_at。
func (s *Server) handleAdminAgreementsPut(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Privacy *string `json:"privacy"`
		User    *string `json:"user"`
		Voice   *string `json:"voice"`
	}
	if !decodeBody(w, r, &req) {
		return
	}
	changed := false
	for _, pair := range []struct {
		dst *string
		key string
	}{
		{req.Privacy, settings.KeyAgreementPrivacy},
		{req.User, settings.KeyAgreementUser},
		{req.Voice, settings.KeyAgreementVoice},
	} {
		if pair.dst == nil {
			continue
		}
		text := *pair.dst
		if len([]rune(text)) > 50000 {
			httpx.Error(w, http.StatusBadRequest, "too_long", "协议全文最长 50000 字")
			return
		}
		if err := settings.Set(s.db, pair.key, text); err != nil {
			s.writeErr(w, err)
			return
		}
		changed = true
	}
	if changed {
		if err := settings.Set(s.db, settings.KeyAgreementsUpdateAt, store.Today()); err != nil {
			s.writeErr(w, err)
			return
		}
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"ok": true, "updated_at": settingRaw(s.db, settings.KeyAgreementsUpdateAt)})
}

// handleAdminAnnouncementPut serves PUT /admin/api/announcement.
// Body: {"title"?, "body"?, "enabled": bool}。启用即 bump version（unix 秒），
// 客户端按「version > 上次已见」决定弹窗，重复启动不重弹；停用保持旧版本号。
func (s *Server) handleAdminAnnouncementPut(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Title   *string `json:"title"`
		Body    *string `json:"body"`
		Enabled bool    `json:"enabled"`
	}
	if !decodeBody(w, r, &req) {
		return
	}
	ann := parseAnnouncement(settingRaw(s.db, settings.KeyAnnouncement))
	if ann == nil {
		ann = &announcementView{}
	}
	if req.Title != nil {
		ann.Title = *req.Title
	}
	if req.Body != nil {
		ann.Body = *req.Body
	}
	if len([]rune(ann.Title)) > 60 || len([]rune(ann.Body)) > 5000 {
		httpx.Error(w, http.StatusBadRequest, "too_long", "公告标题最长 60 字，正文最长 5000 字")
		return
	}
	ann.Enabled = req.Enabled
	if req.Enabled {
		ann.Version = time.Now().Unix() // 启动通知 = 新版本，全员重弹一次
	}
	blob, err := json.Marshal(ann)
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, "internal_error", "服务暂时不可用")
		return
	}
	if err := settings.Set(s.db, settings.KeyAnnouncement, string(blob)); err != nil {
		s.writeErr(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"ok": true, "announcement": ann})
}
