package org

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

var chinaZone = time.FixedZone("CST", 8*3600)

// legitimateTestDictLabels preserves authentic POC / pre-sales testing business
// options while allowing dirty archive test placeholders to be filtered cleanly.
var legitimateTestDictLabels = map[string]bool{
	"测试中":   true,
	"测试成功":  true,
	"测试失败":  true,
	"测试未通过": true,
	"测试通过":  true,
	"测试交付":  true,
	"测试跟进":  true,
}

func isDirtyTestDictItem(label string) bool {
	trimmed := strings.TrimSpace(label)
	if trimmed == "" || legitimateTestDictLabels[trimmed] {
		return false
	}
	return strings.HasPrefix(trimmed, "测试")
}

func formatDictTimestamp(ts, fallback time.Time) string {
	t := ts
	if t.IsZero() {
		t = fallback
	}
	if t.IsZero() {
		t = time.Now()
	}
	return t.In(chinaZone).Format("2006-01-02 15:04")
}

// The archive calls these items. The admin editor uses entries, sort and enabled.
func (d Dictionary) MarshalJSON() ([]byte, error) {
	type fields Dictionary
	items := d.Items
	if items == nil {
		items = []DictionaryItem{}
	}
	d.Items = items
	created := d.CreatedAt
	if created.IsZero() {
		created = d.UpdatedAt
	}
	if created.IsZero() {
		created = time.Now()
	}
	ruleProtected := strings.Contains(d.Description, "谨慎") || strings.Contains(d.Description, "后台规则")
	return json.Marshal(struct {
		fields
		Type          string           `json:"type"`
		Entries       []DictionaryItem `json:"entries"`
		RuleProtected bool             `json:"ruleProtected"`
		CreatedAt     string           `json:"createdAt"`
		UpdatedAt     string           `json:"updatedAt"`
	}{
		fields:        fields(d),
		Type:          d.DictType,
		Entries:       items,
		RuleProtected: ruleProtected,
		CreatedAt:     created.In(chinaZone).Format("2006-01-02"),
		UpdatedAt:     formatDictTimestamp(d.UpdatedAt, d.CreatedAt),
	})
}

func (item DictionaryItem) MarshalJSON() ([]byte, error) {
	type fields DictionaryItem
	return json.Marshal(struct {
		fields
		Sort    int  `json:"sort"`
		Enabled bool `json:"enabled"`
	}{fields(item), item.SortOrder, item.Status == "有效"})
}

func (item *DictionaryItem) UnmarshalJSON(data []byte) error {
	type fields DictionaryItem
	in := struct {
		*fields
		Sort    *int
		Enabled *bool
		Name    string
	}{fields: (*fields)(item)}
	if err := json.Unmarshal(data, &in); err != nil {
		return err
	}
	if in.Sort != nil {
		item.SortOrder = *in.Sort
	}
	if in.Name != "" {
		item.Label = in.Name
	}
	if in.Enabled != nil {
		item.Status = "停用"
		if *in.Enabled {
			item.Status = "有效"
		}
	}
	return nil
}

func listDictionaries(db *gorm.DB, code, category string) (any, error) {
	if code != "" {
		db = db.Where("code=?", code)
	}
	if category != "" && category != "全部" {
		db = db.Where("category=?", category)
	}
	var list []Dictionary
	err := db.Preload("Items", func(q *gorm.DB) *gorm.DB { return q.Order("sort_order, id") }).
		Order("sort_order, id").Find(&list).Error
	if err != nil {
		return nil, err
	}
	for i := range list {
		cleaned := make([]DictionaryItem, 0, len(list[i].Items))
		for _, item := range list[i].Items {
			if isDirtyTestDictItem(item.Label) {
				continue
			}
			cleaned = append(cleaned, item)
		}
		list[i].Items = cleaned
	}
	return list, nil
}

func dmpDictionary(code, category string) bool {
	return strings.HasPrefix(code, "chn_") || strings.HasPrefix(code, "channel") || category == "渠道档案" || category == "渠道申请" || category == "销售借测"
}

func createDictionary(tx *gorm.DB, r *mutation) (any, error) {
	now := time.Now()
	d := Dictionary{Status: "有效", DictType: "简单键值", CreatedAt: now, UpdatedAt: now, Items: []DictionaryItem{}}
	if err := r.decode(&d); err != nil {
		return nil, err
	}
	var input struct {
		Type    string
		Entries []DictionaryItem
	}
	if err := r.decode(&input); err != nil {
		return nil, err
	}
	if input.Type != "" {
		d.DictType = input.Type
	}
	if input.Entries != nil {
		d.Items = input.Entries
	}
	if r.ecp && dmpDictionary(d.Code, d.Category) {
		return nil, bad("字典不适用于当前产品")
	}
	d.ID = r.id
	if strings.TrimSpace(d.Code) == "" || strings.TrimSpace(d.Name) == "" || strings.Contains(d.Code, "/") {
		return nil, bad("请填写字典编码和名称")
	}
	for i := range d.Items {
		item := &d.Items[i]
		if item.Code == "" || item.Label == "" {
			return nil, bad("请填写字典项编码和名称")
		}
		item.ID, item.DictionaryCode = uuid.NewString(), d.Code
		if item.Status == "" {
			item.Status = "有效"
		}
	}
	r.detail = map[string]any{
		"summary":   "新增数据字典 " + d.Name + " (" + d.Code + ")",
		"afterData": map[string]any{"code": d.Code, "name": d.Name, "category": d.Category, "itemCount": len(d.Items)},
	}
	return &d, tx.Create(&d).Error
}

func updateDictionary(tx *gorm.DB, r *mutation) (any, error) {
	code := r.code
	if code == "" {
		code = r.id
	}
	var d Dictionary
	if err := locked(tx).First(&d, "code=?", code).Error; err != nil {
		return nil, err
	}
	before := map[string]any{"code": d.Code, "name": d.Name, "category": d.Category, "status": d.Status}
	var input struct {
		Name        string `json:"name"`
		Category    string `json:"category"`
		DictType    string `json:"dictType"`
		Type        string `json:"type"`
		Description string `json:"description"`
		Status      string `json:"status"`
	}
	if err := r.decode(&input); err != nil {
		return nil, err
	}
	if r.ecp && (dmpDictionary(d.Code, d.Category) || dmpDictionary(d.Code, input.Category)) {
		return nil, gorm.ErrRecordNotFound
	}
	if strings.TrimSpace(input.Name) != "" {
		d.Name = strings.TrimSpace(input.Name)
	}
	if strings.TrimSpace(input.Category) != "" {
		d.Category = strings.TrimSpace(input.Category)
	}
	if strings.TrimSpace(input.DictType) != "" {
		d.DictType = strings.TrimSpace(input.DictType)
	} else if strings.TrimSpace(input.Type) != "" {
		d.DictType = strings.TrimSpace(input.Type)
	}
	if input.Description != "" {
		d.Description = input.Description
	}
	if input.Status == "有效" || input.Status == "停用" {
		d.Status = input.Status
	}
	d.UpdatedAt = time.Now()
	if err := tx.Model(&d).Select("name", "category", "dict_type", "description", "status", "updated_at").Updates(&d).Error; err != nil {
		return nil, err
	}
	if err := tx.Model(&DictionaryItem{}).Where("dictionary_code=?", d.Code).Order("sort_order, id").Find(&d.Items).Error; err != nil {
		return nil, err
	}
	cleaned := make([]DictionaryItem, 0, len(d.Items))
	for _, item := range d.Items {
		if !isDirtyTestDictItem(item.Label) {
			cleaned = append(cleaned, item)
		}
	}
	d.Items = cleaned
	r.detail = map[string]any{
		"summary":    "更新数据字典 " + d.Name + " (" + d.Code + ")",
		"beforeData": before,
		"afterData":  map[string]any{"code": d.Code, "name": d.Name, "category": d.Category, "status": d.Status},
	}
	return &d, nil
}

func saveItem(tx *gorm.DB, r *mutation) (any, error) {
	if r.ecp {
		var d Dictionary
		if err := tx.Select("category").Take(&d, "code=?", r.code).Error; err != nil {
			return nil, err
		}
		if dmpDictionary(r.code, d.Category) {
			return nil, gorm.ErrRecordNotFound
		}
	}
	item := DictionaryItem{Status: "有效"}
	var before map[string]any
	if !r.create {
		if err := locked(tx).First(&item, "dictionary_code=? AND id=?", r.code, r.id).Error; err != nil {
			return nil, err
		}
		before = map[string]any{"code": item.Code, "label": item.Label, "sortOrder": item.SortOrder, "status": item.Status}
	}
	if r.remove {
		if err := tx.Delete(&item).Error; err != nil {
			return nil, err
		}
		if err := tx.Model(&Dictionary{}).Where("code=?", r.code).Update("updated_at", time.Now()).Error; err != nil {
			return nil, err
		}
		r.detail = map[string]any{
			"summary":    "删除字典项 " + r.code + " · " + item.Label,
			"beforeData": before,
			"afterData":  nil,
		}
		return item, nil
	}
	if err := r.decode(&item); err != nil {
		return nil, err
	}
	item.ID, item.DictionaryCode = r.id, r.code
	if strings.TrimSpace(item.Code) == "" || strings.TrimSpace(item.Label) == "" {
		return nil, bad("请填写字典项编码和名称")
	}
	if err := r.persist(tx, &item); err != nil {
		return nil, err
	}
	if err := tx.Model(&Dictionary{}).Where("code=?", r.code).Update("updated_at", time.Now()).Error; err != nil {
		return nil, err
	}
	r.detail = map[string]any{
		"summary":    "维护字典项 " + r.code + " · " + item.Label,
		"beforeData": before,
		"afterData":  map[string]any{"code": item.Code, "label": item.Label, "sortOrder": item.SortOrder, "status": item.Status},
	}
	return &item, nil
}
