package org

import (
	"encoding/json"
	"strings"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// The archive calls these items. The admin editor uses entries, sort and enabled.
func (d Dictionary) MarshalJSON() ([]byte, error) {
	type fields Dictionary
	return json.Marshal(struct {
		fields
		Type    string           `json:"type"`
		Entries []DictionaryItem `json:"entries"`
	}{fields(d), d.DictType, d.Items})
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
	return list, err
}

func createDictionary(tx *gorm.DB, r *mutation) (any, error) {
	d := Dictionary{Status: "有效", DictType: "简单键值", Items: []DictionaryItem{}}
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
	return &d, tx.Create(&d).Error
}

func saveItem(tx *gorm.DB, r *mutation) (any, error) {
	item := DictionaryItem{Status: "有效"}
	if !r.create {
		if err := locked(tx).First(&item, "dictionary_code=? AND id=?", r.code, r.id).Error; err != nil {
			return nil, err
		}
	}
	if r.remove {
		return item, tx.Delete(&item).Error
	}
	if err := r.decode(&item); err != nil {
		return nil, err
	}
	item.ID, item.DictionaryCode = r.id, r.code
	if strings.TrimSpace(item.Code) == "" || strings.TrimSpace(item.Label) == "" {
		return nil, bad("请填写字典项编码和名称")
	}
	return &item, r.persist(tx, &item)
}
