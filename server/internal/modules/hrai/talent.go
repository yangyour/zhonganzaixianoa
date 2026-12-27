package hrai

import (
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/shared"
)

func (m module) lifecycle(c *gin.Context) {
	var in struct{ Action, Detail, NextTitle string }
	id := c.Param("id")
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.Detail) == "" {
		result(c, nil, errInvalid)
		return
	}
	switch in.Action {
	case "离职归档":
		if id == shared.CurrentUser(c).ID {
			result(c, nil, errInvalid)
			return
		}
		m.archiveEmployee(c, id, "", "", in.Detail)
		return
	case "试用转正", "晋升调级":
	default:
		result(c, nil, errInvalid)
		return
	}
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		if in.Action == "试用转正" {
			if e := changed(tx.Exec("UPDATE hr_employee_archives SET regular_date=current_date WHERE id=? AND status='active' AND regular_date IS NULL", id)); e != nil {
				return e
			}
		} else {
			if strings.TrimSpace(in.NextTitle) == "" {
				return errInvalid
			}
			if e := changed(tx.Exec("UPDATE hr_employee_archives SET title=? WHERE id=? AND status='active'", in.NextTitle, id)); e != nil {
				return e
			}
			if e := changed(tx.Exec("UPDATE sys_users SET title=?,updated_at=now() WHERE id=? AND status='active'", in.NextTitle, id)); e != nil {
				return e
			}
		}
		return tx.Exec("INSERT INTO hr_lifecycle_milestones(id,employee_id,event,detail) VALUES(?,?,?,?)", uuid.NewString(), id, in.Action, in.Detail).Error
	})
	result(c, gin.H{"empId": id, "action": in.Action, "date": time.Now().Format(time.DateOnly)}, err)
}

func (m module) calibrate(c *gin.Context) {
	var in struct {
		Grade, Note string
		Score       *float64
		Year        int
	}
	if c.ShouldBindJSON(&in) != nil || in.Score == nil || *in.Score < 0 || *in.Score > 100 || in.Grade == "" {
		result(c, nil, errInvalid)
		return
	}
	if in.Year == 0 {
		in.Year = time.Now().Year()
	}
	id := c.Param("id")
	res := m.db(c).Exec(`INSERT INTO hr_annual_growth_records(id,employee_id,year,grade,score,summary)
        SELECT ?,id,?,?,?,? FROM hr_employee_archives WHERE id=? AND status='active'
        ON CONFLICT(employee_id,year) DO UPDATE SET grade=excluded.grade,score=excluded.score,summary=excluded.summary
        WHERE hr_annual_growth_records.archived_at IS NULL`, uuid.NewString(), in.Year, in.Grade, *in.Score, in.Note, id)
	err := res.Error
	if err == nil && res.RowsAffected == 0 {
		err = errConflict
	}
	result(c, gin.H{"empId": id, "grade": in.Grade, "score": *in.Score, "year": in.Year}, err)
}
func (m module) archivePerformance(c *gin.Context) {
	var in struct{ Year int }
	if c.ShouldBindJSON(&in) != nil || in.Year < 1900 || in.Year > 9999 {
		result(c, nil, errInvalid)
		return
	}
	res := m.db(c).Exec("UPDATE hr_annual_growth_records SET archived_at=? WHERE year=? AND archived_at IS NULL", time.Now(), in.Year)
	result(c, gin.H{"archived": true, "year": in.Year, "archivedCount": res.RowsAffected}, changed(res))
}
func upsertScores(tx *gorm.DB, id string, scores []float64) (float64, error) {
	rules, err := loadHR(tx)
	if err != nil {
		return 0, err
	}
	score := rules.composite(scores)
	return score, changed(tx.Exec(`INSERT INTO hr_competency_assessments(id,employee_id,year,dimensions,composite_score)
        VALUES(?,?,?,?,?) ON CONFLICT(employee_id,year) DO UPDATE SET dimensions=excluded.dimensions,composite_score=excluded.composite_score`,
		uuid.NewString(), id, time.Now().Year(), asJSON(scores), score))
}
func (m module) saveScores(c *gin.Context, body map[string]any) {
	scores, err := fiveScores(body["scores"])
	if err != nil {
		result(c, nil, err)
		return
	}
	id := c.Param("id")
	var composite float64
	err = m.db(c).Transaction(func(tx *gorm.DB) error {
		note, _ := body["note"].(string)
		action, _ := body["developmentAction"].(string)
		if e := changed(tx.Exec("UPDATE hr_employee_archives SET evaluator_note=?,development_action=? WHERE id=? AND status='active'", note, action, id)); e != nil {
			return e
		}
		var e error
		composite, e = upsertScores(tx, id, scores)
		return e
	})
	result(c, gin.H{"empId": id, "savedAt": time.Now().UTC(), "compositeScore": composite}, err)
}
func (m module) addContribution(c *gin.Context) {
	var in struct {
		Dimension, Title, MetricText, SourceKey string
		Points                                  int
	}
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.Title) == "" || strings.TrimSpace(in.Dimension) == "" {
		result(c, nil, errInvalid)
		return
	}
	now := time.Now()
	row := gin.H{"id": uuid.NewString(), "employee_id": c.Param("id"), "dimension": in.Dimension, "title": in.Title, "description": in.Title, "metric_text": in.MetricText, "points": in.Points, "verified_by": shared.CurrentUser(c).Name, "created_at": now}
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		if e := lockActiveArchive(tx, c.Param("id")); e != nil {
			return e
		}
		if in.SourceKey != "" {
			evidence, err := m.contributionEvidence(c, tx, in.SourceKey, nil)
			if err != nil {
				return err
			}
			if len(evidence) != 1 || evidence[0]["empId"] != c.Param("id") || evidence[0]["title"] != in.Title ||
				evidence[0]["dimension"] != in.Dimension || evidence[0]["metricText"] != in.MetricText || evidence[0]["points"] != in.Points {
				return errConflict
			}
			row["id"] = "oa:" + in.SourceKey
		}
		return tx.Table("hr_contribution_records").Create(map[string]any(row)).Error
	})
	result(c, gin.H{"id": row["id"], "year": now.Year(), "dimension": in.Dimension, "title": in.Title, "metricText": in.MetricText, "points": in.Points, "verifiedBy": row["verified_by"], "date": now.Format(time.DateOnly)}, err)
}
func (m module) saveIDP(c *gin.Context) {
	var in struct {
		MentorID        string            `json:"mentorId"`
		MentorName      string            `json:"mentorName"`
		MentorTitle     string            `json:"mentorTitle"`
		FocusDimensions []string          `json:"focusDimensions"`
		TargetCert      string            `json:"targetCert"`
		TargetVendor    string            `json:"targetVendor"`
		Milestones      map[string]string `json:"milestones"`
		UpdatedAt       string            `json:"updatedAt"`
	}
	if c.ShouldBindJSON(&in) != nil || in.Milestones["day30"] == "" || in.Milestones["day60"] == "" || in.Milestones["day90"] == "" {
		result(c, nil, errInvalid)
		return
	}
	id := c.Param("id")
	now := time.Now()
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		var emp struct{ ID string }
		if e := tx.Table("hr_employee_archives").Select("id").Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=? AND status='active'", id).Take(&emp).Error; e != nil {
			return e
		}
		var mentors []struct{ ID, Name, Title string }
		q := tx.Table("sys_users").Select("id,name,title").Where("status='active' AND id<>?", id)
		if in.MentorID != "" {
			q = q.Where("id=?", in.MentorID)
		} else {
			q = q.Where("name=?", strings.TrimSpace(in.MentorName))
		}
		if e := q.Limit(2).Find(&mentors).Error; e != nil {
			return e
		}
		if len(mentors) != 1 {
			return errInvalid
		}
		in.MentorID, in.MentorName = mentors[0].ID, mentors[0].Name
		if in.MentorTitle == "" {
			in.MentorTitle = mentors[0].Title
		}
		if in.FocusDimensions == nil {
			in.FocusDimensions = []string{}
		}
		values := map[string]any{"mentor_id": in.MentorID, "mentor_name": in.MentorName, "mentor_title": in.MentorTitle, "focus_dimensions": asJSON(in.FocusDimensions), "target_cert": in.TargetCert, "target_vendor": in.TargetVendor, "updated_at": now}
		for _, k := range []string{"day30", "day60", "day90"} {
			values[k] = in.Milestones[k]
		}
		var ids []string
		if e := tx.Table("hr_idp_plans").Where("employee_id=?", id).Order("updated_at DESC,id").Limit(1).Pluck("id", &ids).Error; e != nil {
			return e
		}
		if len(ids) > 0 {
			return changed(tx.Table("hr_idp_plans").Where("id=?", ids[0]).Updates(values))
		}
		values["employee_id"], values["id"] = id, uuid.NewString()
		return tx.Table("hr_idp_plans").Create(&values).Error
	})
	in.UpdatedAt = now.Format(time.DateOnly)
	result(c, in, err)
}
func (m module) syncMold(c *gin.Context) {
	track := c.Param("id")
	now := time.Now().UTC()
	err := changed(m.db(c).Exec(`UPDATE hr_role_portrait_molds AS t SET
        recruitment_snapshot=to_jsonb(t)-'recruitment_snapshot'-'synced_at',synced_at=? WHERE track=? OR id=?`, now, track, track))
	result(c, gin.H{"track": track, "syncedAt": now}, err)
}
