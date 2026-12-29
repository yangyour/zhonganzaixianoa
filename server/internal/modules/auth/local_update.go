package auth

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type updateJob struct {
	ID            string     `json:"id"`
	FromEdition   string     `json:"fromEdition"`
	TargetEdition string     `json:"targetEdition"`
	FromVersion   string     `json:"fromVersion"`
	TargetVersion string     `json:"targetVersion"`
	LicenseID     string     `json:"licenseId"`
	State         string     `json:"state"`
	BackupFile    string     `json:"backupFile"`
	TriggeredBy   string     `json:"triggeredBy"`
	CreatedAt     time.Time  `json:"createdAt"`
	CompletedAt   *time.Time `json:"completedAt,omitempty"`
	Note          string     `json:"note"`
	ProgressPct   int        `json:"progressPct"`
}

func (m *Module) localUpdate(c *gin.Context) {
	v, err := m.readLicense(c)
	if err != nil {
		unavailable(c)
		return
	}
	db := m.deps.DB.WithContext(c.Request.Context())
	cfg := m.deps.Cfg
	var release struct {
		Version string
		SizeMB  float64
		Notes   string
	}
	if err := db.Table("sys_local_releases").Select("version,size_mb,notes::text").Where("product_line=? AND edition=? AND channel=?", cfg.ProductLine, v.EditionID, v.UpgradeChannel).Order("published_at DESC").Limit(1).Find(&release).Error; err != nil {
		unavailable(c)
		return
	}
	available := v.Upgrade && release.Version != "" && release.Version != cfg.AppVersion && cfg.AppVersion != "未标注"
	if c.Request.Method == "POST" {
		var in struct{ TargetEdition string }
		key := strings.TrimSpace(c.GetHeader("Idempotency-Key"))
		if c.ShouldBindJSON(&in) != nil || key == "" || len(key) > 128 || (in.TargetEdition != "" && in.TargetEdition != v.EditionID) {
			response.BadRequest(c, "请核对升级请求")
			return
		}
		if !available {
			response.Fail(c, 409, 40901, "没有可用的升级包")
			return
		}
		result := db.Exec(`INSERT INTO sys_local_update_jobs(request_key,from_version,target_version,from_edition,target_edition,license_id,triggered_by) VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`, key, cfg.AppVersion, release.Version, v.EditionID, v.EditionID, v.LicenseID, shared.CurrentUser(c).Name)
		if result.Error != nil {
			unavailable(c)
			return
		}
		if result.RowsAffected == 0 {
			var n int64
			if db.Table("sys_local_update_jobs").Where("request_key=? AND license_id=? AND target_version=?", key, v.LicenseID, release.Version).Count(&n).Error != nil {
				unavailable(c)
				return
			}
			if n == 0 {
				response.Fail(c, 409, 40902, "已有升级任务")
				return
			}
		}
	}
	jobs := []updateJob{}
	if err := db.Table("sys_local_update_jobs").Order("created_at DESC").Limit(30).Find(&jobs).Error; err != nil {
		unavailable(c)
		return
	}
	notes := []string{}
	if release.Notes != "" {
		if err = json.Unmarshal([]byte(release.Notes), &notes); err != nil {
			unavailable(c)
			return
		}
	}
	if release.Version == "" {
		release.Version = cfg.AppVersion
	}
	out := gin.H{"state": "IDLE", "currentEdition": v.EditionID, "targetEdition": v.EditionID, "currentVersion": cfg.AppVersion, "latestVersion": release.Version, "hasUpdate": available, "releaseNotes": notes, "packageSizeMb": release.SizeMB, "history": jobs, "stepMessage": "", "progressPct": 0}
	if len(jobs) > 0 {
		job := jobs[0]
		out["state"] = job.State
		out["stepMessage"] = job.Note
		out["progressPct"] = job.ProgressPct
		out["backupFile"] = job.BackupFile
		if job.State != "COMPLETED" && job.State != "FAILED" && job.State != "ROLLED_BACK" {
			out["activeJobId"] = job.ID
		}
	}
	response.OK(c, out)
}
