package synergy

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

type savedView struct {
	ID        string          `json:"id"`
	PageCode  string          `json:"pageCode"`
	ViewName  string          `json:"viewName"`
	Filters   json.RawMessage `json:"filters" gorm:"column:filters_json"`
	IsDefault bool            `json:"isDefault"`
	CreatedAt time.Time       `json:"createdAt"`
}

func (m *Module) savedViews(c *gin.Context) {
	db, uid := m.db(c.Request.Context()), shared.CurrentUser(c).ID
	var v savedView
	if c.Request.Method == http.MethodPost {
		if !bind(c, &v) {
			return
		}
	} else {
		v.PageCode = c.DefaultQuery("pageCode", c.Query("module"))
	}
	v.PageCode = strings.TrimSpace(v.PageCode)
	if v.PageCode == "" || utf8.RuneCountInString(v.PageCode) > 128 {
		finish(c, nil, errInvalid)
		return
	}
	if c.Request.Method == http.MethodGet {
		rows := []savedView{}
		err := db.Table("sys_user_saved_views").Where("user_id=? AND page_code=?", uid, v.PageCode).Order("is_default DESC,created_at,id").Find(&rows).Error
		finish(c, rows, err)
		return
	}
	v.ViewName = strings.TrimSpace(v.ViewName)
	if v.ViewName == "" || utf8.RuneCountInString(v.ViewName) > 128 || len(v.Filters) == 0 || v.Filters[0] != '{' {
		finish(c, nil, errInvalid)
		return
	}
	err := db.Transaction(func(tx *gorm.DB) error {
		// Serialize changes even when this page has no saved views yet.
		if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", "zhonganoa:views:"+uid+":"+v.PageCode).Error; err != nil {
			return err
		}
		if v.IsDefault {
			if err := tx.Exec("UPDATE sys_user_saved_views SET is_default=false WHERE user_id=? AND page_code=? AND is_default", uid, v.PageCode).Error; err != nil {
				return err
			}
		}
		return tx.Raw(`INSERT INTO sys_user_saved_views(id,user_id,page_code,view_name,filters_json,is_default)
 VALUES(?,?,?,?,?::jsonb,?) ON CONFLICT(user_id,page_code,view_name) DO UPDATE SET
 filters_json=excluded.filters_json,is_default=excluded.is_default RETURNING id,created_at`, newID("view"), uid, v.PageCode, v.ViewName, string(v.Filters), v.IsDefault).Row().Scan(&v.ID, &v.CreatedAt)
	})
	finish(c, v, err)
}

func (m *Module) deleteView(c *gin.Context) {
	id := c.Param("id")
	res := m.db(c.Request.Context()).Exec("DELETE FROM sys_user_saved_views WHERE id=? AND user_id=?", id, shared.CurrentUser(c).ID)
	if res.Error == nil && res.RowsAffected == 0 {
		finish(c, nil, gorm.ErrRecordNotFound)
		return
	}
	finish(c, gin.H{"id": id}, res.Error)
}
