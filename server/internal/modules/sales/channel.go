package sales

import (
	"encoding/json"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"strings"
	"time"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type ChannelFields struct {
	ChannelID      string `json:"channelId,omitempty"`
	DemandScenario string `json:"demandScenario"`
	BizMode        string `json:"bizMode"`
	SourceMode     string `json:"sourceMode"`
	ProductLine    string `json:"productLine"`
}

func (s service) channel(tx *gorm.DB, u *shared.AuthUser, id string) (string, string, error) {
	if id == "" {
		return "", "", nil
	}
	if !s.deps.Features.IsEnabled(tx.Statement.Context, "basics.channel") {
		return "", "", gorm.ErrRecordNotFound
	}
	var ch struct{ Name, Level string }
	q := s.deps.Perm.ApplyDataScope(tx.Table("chn_partners"), u, shared.ScopeColumns{OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "owner_id", AfterSalesCol: "owner_id", CollabArrayCol: "collaborators"})
	err := q.Select("name,level").Clauses(clause.Locking{Strength: "SHARE"}).Where("id=? AND status<>'已冻结' AND coop_stage<>'公海渠道'", id).Take(&ch).Error
	return ch.Name, ch.Level, err
}

func (s service) urge(c *gin.Context) {
	var p project
	u := shared.CurrentUser(c)
	now := time.Now()
	err := s.db(c).Transaction(func(tx *gorm.DB) error {
		if err := s.projects(tx, u).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&p, "id=?", c.Param("id")).Error; err != nil {
			return err
		}
		if p.Stage == "4-1" || p.Stage == "lost" || !p.StageActive {
			return invalid("项目已结束或暂停")
		}
		p.UrgeCount++
		if err := tx.Model(&p).Updates(map[string]any{"urge_count": p.UrgeCount, "last_urged_at": now}).Error; err != nil {
			return err
		}
		if err := tx.Exec("INSERT INTO sys_notifications(id,user_id,title,content,biz_type,biz_id) VALUES(?,?,?,?,?,?)", uuid.NewString(), p.OwnerID, "项目跟进提醒", u.Name+" 提醒你跟进 "+p.Name, "project", p.ID).Error; err != nil {
			return err
		}
		return writeTrack(tx, u, p.ID, "催办", gin.H{"urgeCount": p.UrgeCount})
	})
	if !failed(c, err) {
		s.saved(c, "project.urge", p.ID, gin.H{"projectId": p.ID, "urgeCount": p.UrgeCount, "lastUrgedAt": now})
	}
}

func (s service) changeChannel(c *gin.Context) {
	var in struct{ ToChannelID, Reason string }
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.Reason) == "" {
		response.BadRequest(c, "请填写变更原因")
		return
	}
	u := shared.CurrentUser(c)
	id := uuid.NewString()
	var form json.RawMessage
	err := s.db(c).Transaction(func(tx *gorm.DB) error {
		var p project
		if err := s.projects(tx, u).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&p, "id=?", c.Param("id")).Error; err != nil {
			return err
		}
		if len(p.ChannelChange) > 0 || p.ChannelID == in.ToChannelID || !p.StageActive || p.Stage == "4-1" || p.Stage == "lost" {
			return invalid("请核对项目状态和目标渠道")
		}
		name, level, err := s.channel(tx, u, in.ToChannelID)
		if err != nil {
			return err
		}
		form, err = json.Marshal(gin.H{"id": id, "projectId": p.ID, "projectName": p.Name, "applicantId": u.ID, "applicantName": u.Name, "createdAt": time.Now(), "status": "PENDING", "reason": strings.TrimSpace(in.Reason), "toChannelId": in.ToChannelID, "toChannelName": name, "toChannelLevel": level, "fromChannelId": p.ChannelID, "fromChannelName": p.ChannelName})
		if err != nil {
			return err
		}
		if err := tx.Model(&p).Update("channel_change", form).Error; err != nil {
			return err
		}
		_, err = workflow.StartInTx(tx, s.deps, u, workflow.StartRequest{TemplateCode: "wf_channel_change", Title: "渠道变更 " + p.Name, RelatedBizType: "channelChange", RelatedBizID: id, FormData: form})
		return err
	})
	if !failed(c, err) {
		s.saved(c, "project.channelChange", id, form)
	}
}

func (s service) reviewChannel(c *gin.Context) {
	var in struct {
		Status string `binding:"required,oneof=APPROVED REJECTED"`
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请选择审批结果")
		return
	}
	action := map[string]string{"APPROVED": "approve", "REJECTED": "reject"}[in.Status]
	id := c.Param("changeId")
	state, err := workflow.ReviewChannelChange(s.db(c), s.deps, shared.CurrentUser(c), id, action)
	if !failed(c, err) {
		if state == "RUNNING" {
			state = "PENDING"
		}
		s.saved(c, "project.channelReview", id, gin.H{"id": id, "status": state})
	}
}

func (s service) channelHistory(c *gin.Context) {
	var p project
	if failed(c, s.projects(s.db(c), shared.CurrentUser(c)).Take(&p, "id=?", c.Param("id")).Error) {
		return
	}
	var rows []struct {
		FormData  json.RawMessage
		Status    string
		UpdatedAt time.Time
	}
	err := s.db(c).Table("wf_instances").Select("form_data,status,updated_at").
		Where("related_biz_type='channelChange' AND template_code='wf_channel_change' AND form_data->>'projectId'=?", p.ID).Order("created_at DESC").Find(&rows).Error
	if failed(c, err) {
		return
	}
	out := []gin.H{}
	for _, row := range rows {
		var v gin.H
		if failed(c, json.Unmarshal(row.FormData, &v)) {
			return
		}
		if row.Status != "RUNNING" {
			v["status"] = "REJECTED"
			if row.Status == "APPROVED" {
				v["status"] = "APPROVED"
			}
			v["reviewedAt"] = row.UpdatedAt
		}
		out = append(out, v)
	}
	response.OK(c, out)
}

// 项目报表复用看板的可见范围，返回同一批明细供客户端按标签重算。
func (s service) projectReport(c *gin.Context) {
	now := time.Now().In(businessZone)
	db := s.db(c)
	u := shared.CurrentUser(c)
	limits, err := readLimits(db)
	if failed(c, err) {
		return
	}
	q := s.projects(db, u)
	if v := first(c.Query("ownerId")); v != "" && v != "全部" {
		q = q.Where("(owner_name=? OR owner_id=?)", v, v)
	}
	if v := first(c.Query("region")); v != "" && v != "全部" {
		q = q.Where("channel_id IN (SELECT id FROM chn_partners WHERE region=?)", v)
	}
	if v := c.Query("channelId"); v != "" && v != "全部" {
		if v == "__direct__" {
			v = ""
		}
		q = q.Where("channel_id=?", v)
	}
	rows := []project{}
	if failed(c, withEquipment(q).Order("expected_amount DESC,id").Find(&rows).Error) {
		return
	}
	for n := range rows {
		rows[n].describe(now, limits)
		rows[n].maskChannels(c)
	}
	target, err := s.target(c, now.Year())
	if failed(c, err) {
		return
	}
	response.OK(c, gin.H{"projects": rows, "annualTargetWan": float64(target) / 1e6})
}

func (p *project) maskChannels(c *gin.Context) {
	if c.GetBool("hideProjectChannels") {
		p.ChannelID, p.ChannelName, p.ChannelLevel, p.ChannelChange = "", "", "", nil
	}
}
