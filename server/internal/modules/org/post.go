package org

import (
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

func (m *Module) registerPosts(admin *gin.RouterGroup) {
	admin.GET("/posts", m.read(listPosts))
	admin.POST("/posts", m.write("posts", "create", savePost))
	admin.PUT("/posts/:id", m.write("posts", "update", savePost))
	admin.DELETE("/posts/:id", m.write("posts", "delete", savePost))
}

// PostFields limits partial updates to the fields in UpsertSysPostPayload.
type PostFields struct {
	Code      string `json:"code"`
	Name      string `json:"name"`
	Category  string `json:"category"`
	LevelBand string `json:"levelBand"`
	SortOrder int    `json:"sortOrder"`
	Status    string `json:"status"`
	Remark    string `json:"remark"`
}

type post struct {
	ID string `json:"id"`
	PostFields
	MemberCount int64     `json:"memberCount" gorm:"->;-:migration"`
	CreatedAt   time.Time `json:"-" gorm:"<-:create"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

func (post) TableName() string { return "sys_posts" }

// Organization profiles store a title, not a post ID. Match the whole title
// so that a senior account manager is not counted under both job names.
func postsWithMembers(db *gorm.DB) *gorm.DB {
	return db.Model(&post{}).Select("sys_posts.*, count(u.id) AS member_count").
		Joins("LEFT JOIN sys_users u ON trim(u.title) = sys_posts.name AND u.status = 'active'").
		Group("sys_posts.id")
}

func listPosts(db *gorm.DB, c *gin.Context) (any, error) {
	q := postsWithMembers(db)
	if status := strings.TrimSpace(c.Query("status")); status != "" && status != "ALL" {
		if status != "active" && status != "disabled" {
			return nil, bad("岗位状态无效")
		}
		q = q.Where("sys_posts.status = ?", status)
	}
	if category := strings.TrimSpace(c.Query("category")); category != "" && category != "ALL" {
		q = q.Where("sys_posts.category = ?", category)
	}
	if kw := strings.TrimSpace(c.Query("keyword")); kw != "" {
		term := "%" + strings.NewReplacer("!", "!!", "%", "!%", "_", "!_").Replace(kw) + "%"
		q = q.Where(`lower(sys_posts.code) LIKE lower(?) ESCAPE '!'
            OR lower(sys_posts.name) LIKE lower(?) ESCAPE '!'
            OR lower(sys_posts.level_band) LIKE lower(?) ESCAPE '!'
            OR lower(sys_posts.remark) LIKE lower(?) ESCAPE '!'`, term, term, term, term)
	}
	var items []post
	err := q.Order("sys_posts.sort_order, sys_posts.code").Find(&items).Error
	return items, err
}

func savePost(tx *gorm.DB, r *mutation) (any, error) {
	p := post{ID: r.id, PostFields: PostFields{Status: "active"}}
	r.detail = map[string]any{}
	if !r.create {
		if err := locked(tx).First(&p).Error; err != nil {
			return nil, err
		}
		r.detail["beforeData"] = p.PostFields
	}
	if r.remove {
		r.detail["summary"] = "删除岗位 " + p.Name
		return nil, tx.Delete(&p).Error
	}
	if err := r.decode(&p.PostFields); err != nil {
		return nil, err
	}
	p.Code = strings.TrimSpace(p.Code)
	p.Name = strings.TrimSpace(p.Name)
	p.Category = strings.TrimSpace(p.Category)
	p.LevelBand = strings.TrimSpace(p.LevelBand)
	p.Remark = strings.TrimSpace(p.Remark)
	if p.Code == "" || p.Name == "" || p.Category == "" {
		return nil, bad("请填写岗位编码、名称和职位序列")
	}
	if p.Status != "active" && p.Status != "disabled" {
		return nil, bad("岗位状态无效")
	}
	if p.SortOrder < 0 || p.SortOrder > 9999 {
		return nil, bad("排序号须在 0 到 9999 之间")
	}
	if err := r.persist(tx, &p); err != nil {
		return nil, err
	}
	if err := postsWithMembers(tx).First(&p).Error; err != nil {
		return nil, err
	}
	r.detail["summary"] = "修改岗位 " + p.Name
	if r.create {
		r.detail["summary"] = "新增岗位 " + p.Name
	}
	r.detail["afterData"] = p.PostFields
	return &p, nil
}
