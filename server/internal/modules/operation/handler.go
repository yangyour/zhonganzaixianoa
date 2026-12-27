package operation

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/modules/commerce"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

var errRenewalArchived = errors.New("续费单已归档，请刷新看板")

const notArchived = "stage NOT IN ('已弃续','已合并')"

var errContractExists = errors.New("续约合同编号已占用，请核对合同")
var errContractDenied = errors.New("请由有合同权限的续费负责人提交")
var errChecksIncomplete = errors.New("请先完成两项续签核验，再确认赢单")

var errRenewalAmount = errors.New("请先填写大于零的续费金额，再确认续签")

// 续费金额与合同明细均以分为最小单位，禁止小数在写库时被静默舍入。
func validRenewalAmount(value float64) bool {
	_, fraction, _ := strings.Cut(strconv.FormatFloat(value, 'f', -1, 64), ".")
	return value >= 0 && value < 1e16 && len(fraction) <= 2
}

func buildRenewalContractNo(renewalNo string) string {
	trimmed := strings.TrimSpace(renewalNo)
	trimmed = strings.TrimPrefix(trimmed, "XF-")
	if trimmed == "" {
		trimmed = uuid.NewString()[:8]
	}
	return "XSHT-XF-" + trimmed
}

func matchesExpirySelection(days int, expiryFilter, bucket string) bool {
	if bucket != "" {
		switch bucket {
		case "expired":
			return days < 0
		case "30d":
			return days >= 0 && days <= 30
		case "60d":
			return days >= 31 && days <= 60
		case "90d":
			return days >= 61 && days <= 90
		default:
			return true
		}
	}
	switch expiryFilter {
	case "已过保":
		return days < 0
	case "30天内":
		return days >= 0 && days <= 30
	case "60天内":
		return days >= 0 && days <= 60
	case "90天内":
		return days >= 0 && days <= 90
	default:
		return true
	}
}

func (s service) db(c *gin.Context) *gorm.DB { return s.deps.DB.WithContext(c.Request.Context()) }

func (s service) showAmount(c *gin.Context) bool {
	return s.deps.Perm.HasAction(c.Request.Context(), shared.CurrentUser(c), "field", "unmaskAmount")
}

func failed(c *gin.Context, err error) bool {
	switch {
	case err == nil:
		return false
	case errors.Is(err, gorm.ErrRecordNotFound):
		response.NotFound(c, "记录不存在或无权访问")
	case errors.Is(err, errContractDenied):
		response.Forbidden(c, err.Error())
	case errors.Is(err, errRenewalArchived), errors.Is(err, errBusy), errors.Is(err, errContractExists), errors.Is(err, errReplayConflict):
		response.Fail(c, http.StatusConflict, 40901, err.Error())
	case errors.Is(err, errInvalidItem):
		response.BadRequest(c, err.Error())
	default:
		response.ServerError(c, "操作失败，请稍后重试")
	}
	return true
}

func (s service) audit(c *gin.Context, action, id string, detail gin.H) {
	if s.deps.Audit != nil {
		s.deps.Audit.Record(c.Request.Context(), shared.CurrentUser(c), "operation", action, id, detail, c.ClientIP())
	}
}

func (s service) generateRenewals(c *gin.Context) {
	if !s.deps.Features.IsEnabled(c.Request.Context(), "basics.asset") {
		response.Forbidden(c, "未开通客户资产")
		return
	}
	count, err := s.generate(c.Request.Context(), shared.CurrentUser(c))
	if failed(c, err) {
		return
	}
	data := gin.H{"createdCount": count, "scannedAt": time.Now()}
	s.audit(c, "renewals.generate", "", data)
	response.OK(c, data)
}

func listFilters(c *gin.Context, q *gorm.DB, fields string) *gorm.DB {
	if v := c.Query("owner"); v != "" {
		q = q.Where("owner_name=?", v)
	}
	if v := c.Query("brand"); v != "" {
		q = q.Where("vendor_brand=?", NormalizeVendorBrand(v))
	}
	if v := strings.TrimSpace(c.Query("keyword")); v != "" {
		q = q.Where("concat_ws(' ',"+fields+") ILIKE ?", "%"+v+"%")
	}
	return q
}

func (s service) renewals(c *gin.Context) {
	u := shared.CurrentUser(c)
	board := strings.HasSuffix(c.Request.URL.Path, "/board")
	bucket := c.Query("expiryBucket")
	expiryFilter := c.Query("expiryFilter")
	switch bucket {
	case "", "expired", "30d", "60d", "90d":
	default:
		response.BadRequest(c, "到期区间无效")
		return
	}

	q := s.scoped(s.db(c), u, "op_renewal_projects")
	// 看板只统计仍在跟进或签约的单据。归档明细仍可从续费清单查询。
	if board {
		q = q.Where(notArchived)
	}
	q = listFilters(c, q, "customer_name,renewal_no,sn_code,orig_contract_no")
	if pool := c.Query("pool"); pool != "" {
		q = q.Where("win_status=?", pool)
	}
	if !board {
		switch bucket {
		case "":
			switch expiryFilter {
			case "已过保":
				bucket = "expired"
			case "30天内", "60天内", "90天内":
				days := map[string]int{"30天内": 30, "60天内": 60, "90天内": 90}[expiryFilter]
				q = q.Where("service_end BETWEEN "+today+" AND "+today+"+?::integer", days)
			}
		}
		if bucket == "expired" {
			q = q.Where("service_end<" + today)
		} else if bucket != "" {
			limits := map[string][2]int{"30d": {0, 30}, "60d": {31, 60}, "90d": {61, 90}}[bucket]
			q = q.Where("service_end BETWEEN "+today+"+?::integer AND "+today+"+?::integer", limits[0], limits[1])
		}
	}

	rows := []renewal{}
	err := q.Select(`id,renewal_no,asset_id,target_year,customer_id,customer_name,orig_contract_no,vendor_brand,
 progress,renewal_checks,extra,sn_code,service_end::text AS service_end,win_status,stage,estimated_amount,sum(estimated_amount) OVER (PARTITION BY win_status) AS pool_amount,owner_id,owner_name,dept_id,
 service_end-` + today + ` AS days_to_expiry`).Order("service_end,id").Find(&rows).Error
	if failed(c, err) {
		return
	}
	show := s.showAmount(c)
	if board {
		// 上期金额只认同一资产、同一客户的已成交续费单，沿用当前人的查看范围。
		type historyKey struct{ AssetID, CustomerID string }
		history := make(map[historyKey]map[int]float64)
		assetIDs := make([]string, 0, len(rows))
		for _, row := range rows {
			assetIDs = append(assetIDs, row.AssetID)
		}
		if len(assetIDs) > 0 {
			var previous []renewal
			cols := "asset_id,customer_id,target_year"
			if show {
				cols += ",estimated_amount"
			}
			if err := s.scoped(s.db(c), u, "op_renewal_projects").
				Select(cols).Where("asset_id IN ? AND stage='已签约'", assetIDs).
				Find(&previous).Error; failed(c, err) {
				return
			}
			for _, record := range previous {
				key := historyKey{record.AssetID, record.CustomerID}
				if history[key] == nil {
					history[key] = make(map[int]float64)
				}
				var amount float64
				if record.EstimatedAmount != nil {
					amount = *record.EstimatedAmount
				}
				history[key][record.TargetYear] = amount
			}
		}
		// 成交不等于已经生成合同。按当前人可见的真实关联单据回读，避免展示原合同或推测的单号。
		contracts := make(map[string]string)
		if s.deps.Features.IsEnabled(c.Request.Context(), "commerce.salesContract") &&
			s.deps.Perm.HasAction(c.Request.Context(), u, "commerce.salesContract", "view") {
			ids := make([]string, 0)
			for _, row := range rows {
				if row.Stage == "已签约" {
					ids = append(ids, row.ID)
				}
			}
			if len(ids) > 0 {
				var linked []struct{ ProjectID, ContractNo string }
				if err := s.scoped(s.db(c), u, "com_sales_contracts").
					Select("DISTINCT ON (project_id) project_id,contract_no").Where("project_id IN ?", ids).Order("project_id,created_at DESC,id DESC").
					Find(&linked).Error; failed(c, err) {
					return
				}
				for _, contract := range linked {
					contracts[contract.ProjectID] = contract.ContractNo
				}
			}
		}
		var metaRows []struct {
			VendorBrand string
			OwnerName   string
		}
		if err := s.scoped(s.db(c), u, "op_renewal_projects").
			Where(notArchived).Select("DISTINCT vendor_brand, owner_name").
			Find(&metaRows).Error; failed(c, err) {
			return
		}
		brandSet := map[string]bool{}
		ownerSet := map[string]bool{}
		for _, m := range metaRows {
			if b := NormalizeVendorBrand(m.VendorBrand); b != "" {
				brandSet[b] = true
			}
			if o := strings.TrimSpace(m.OwnerName); o != "" {
				ownerSet[o] = true
			}
		}
		brands := make([]string, 0, len(brandSet))
		for b := range brandSet {
			brands = append(brands, b)
		}
		sort.Strings(brands)
		owners := make([]string, 0, len(ownerSet))
		for o := range ownerSet {
			owners = append(owners, o)
		}
		sort.Strings(owners)

		expiryCounts := gin.H{
			"all":      len(rows),
			"expired":  0,
			"within30": 0,
			"within60": 0,
			"within90": 0,
		}
		items := make([]gin.H, 0, len(rows))
		for _, row := range rows {
			row.ExpiryBucket = expiryBucket(row.DaysToExpiry)
			row.VendorBrand = NormalizeVendorBrand(row.VendorBrand)
			if row.DaysToExpiry < 0 {
				expiryCounts["expired"] = expiryCounts["expired"].(int) + 1
			} else {
				if row.DaysToExpiry <= 30 {
					expiryCounts["within30"] = expiryCounts["within30"].(int) + 1
				}
				if row.DaysToExpiry <= 60 {
					expiryCounts["within60"] = expiryCounts["within60"].(int) + 1
				}
				if row.DaysToExpiry <= 90 {
					expiryCounts["within90"] = expiryCounts["within90"].(int) + 1
				}
			}
			if !matchesExpirySelection(row.DaysToExpiry, expiryFilter, bucket) {
				continue
			}
			if !show {
				row.EstimatedAmount = nil
			}
			past := history[historyKey{row.AssetID, row.CustomerID}]
			count := 1
			for year := range past {
				if year < row.TargetYear {
					count++
				}
			}
			var lastYear *float64
			if amount, ok := past[row.TargetYear-1]; ok && show {
				lastYear = &amount
			}
			checks := row.RenewalChecks
			if len(checks) != 2 {
				checks = []bool{false, false}
			}
			items = append(items, gin.H{
				"customerId":          row.CustomerID,
				"lastYearPremium":     lastYear,
				"renewCount":          count,
				"id":                  row.ID,
				"code":                row.RenewalNo,
				"customer":            row.CustomerName,
				"owner":               row.OwnerName,
				"title":               row.VendorBrand + " 维保续费",
				"brand":               row.VendorBrand,
				"status":              row.WinStatus,
				"stage":               row.Stage,
				"amount":              row.EstimatedAmount,
				"date":                row.ServiceEnd,
				"expiryDate":          row.ServiceEnd,
				"daysToExpiry":        row.DaysToExpiry,
				"snCode":              row.SNCode,
				"linkedContractCode":  row.OrigContractNo,
				"renewalContractCode": contracts[row.ID],
				"progress":            row.Progress,
				"renewalChecks":       checks,
				"extra":               row.Extra,
			})
		}
		response.OK(c, gin.H{
			"items":        items,
			"expiryCounts": expiryCounts,
			"brands":       brands,
			"owners":       owners,
			"amountMasked": !show,
		})
		return
	}

	type pool struct {
		Items  []renewal `json:"items"`
		Count  int       `json:"count"`
		Amount *float64  `json:"amount"`
	}
	pools := map[string]*pool{}
	for _, name := range []string{"必签", "可控", "参与"} {
		p := &pool{Items: []renewal{}}
		if show {
			p.Amount = new(float64)
		}
		pools[name] = p
	}
	for _, row := range rows {
		row.ExpiryBucket = expiryBucket(row.DaysToExpiry)
		row.VendorBrand = NormalizeVendorBrand(row.VendorBrand)
		p := pools[row.WinStatus]
		if show {
			p.Amount = row.PoolAmount
		} else {
			row.EstimatedAmount = nil
		}
		p.Count++
		p.Items = append(p.Items, row)
	}
	response.OK(c, gin.H{"pools": pools, "total": len(rows)})
}

func (s service) confirmRenewalWin(c *gin.Context) {
	var in struct {
		RenewalChecks  []bool   `json:"renewalChecks"`
		Amount         *float64 `json:"amount"`
		IdempotencyKey string   `json:"idempotencyKey"`
	}
	if c.Request.Body != nil && c.Request.ContentLength != 0 {
		if err := c.ShouldBindJSON(&in); err != nil && !errors.Is(err, io.EOF) {
			response.BadRequest(c, "请检查续费赢单确认参数")
			return
		}
	}
	if in.RenewalChecks != nil && len(in.RenewalChecks) != 2 {
		response.BadRequest(c, "请检查续费核验项")
		return
	}
	if in.Amount != nil && !s.showAmount(c) {
		response.Forbidden(c, "无权修改续费金额")
		return
	}
	if in.Amount != nil && !validRenewalAmount(*in.Amount) {
		response.BadRequest(c, "请检查续费金额")
		return
	}

	id := strings.TrimSpace(c.Param("id"))
	if id == "" {
		response.BadRequest(c, "续费项目 ID 不能为空")
		return
	}

	u := shared.CurrentUser(c)
	db := s.db(c)
	now := time.Now()
	var (
		contractCode, workflowID string
		finalAmount              float64
	)

	err := db.Transaction(func(tx *gorm.DB) error {
		var row renewal
		err := s.scoped(tx, u, "op_renewal_projects").
			Select("id,renewal_no,asset_id,target_year,customer_id,customer_name,orig_contract_no,vendor_brand,sn_code,service_end::text AS service_end,win_status,stage,progress,renewal_checks,extra,estimated_amount,owner_id,owner_name,dept_id,updated_at").
			Where("id=?", id).Clauses(clause.Locking{Strength: "UPDATE"}).
			Take(&row).Error
		if err != nil {
			return err
		}

		// 行锁串行化赢单与更新。重复确认直接返回原合同，避免金额、时间与合同脱节。
		if row.Stage == "已弃续" || row.Stage == "已合并" {
			return gorm.ErrRecordNotFound
		}
		if row.Stage == "已签约" {
			now = row.UpdatedAt
			if s.deps.Features.IsEnabled(c.Request.Context(), "commerce.salesContract") {
				// A replay must return the linked document, not a guessed number.
				var saved struct{ ContractNo, WorkflowID string }
				err := tx.Raw(`SELECT c.contract_no,coalesce(w.id,'') AS workflow_id
                    FROM com_sales_contracts c LEFT JOIN wf_instances w
                    ON w.related_biz_type='salesContract' AND w.related_biz_id=c.id
                    WHERE c.project_id=? ORDER BY c.created_at DESC,w.created_at DESC LIMIT 1`, row.ID).Scan(&saved).Error
				contractCode, workflowID = saved.ContractNo, saved.WorkflowID
				return err
			}
			return nil
		}
		checks := row.RenewalChecks
		if in.RenewalChecks != nil {
			checks = in.RenewalChecks
		}
		if len(checks) != 2 || !checks[0] || !checks[1] {
			return errChecksIncomplete
		}

		if row.EstimatedAmount != nil {
			finalAmount = *row.EstimatedAmount
		}
		if in.Amount != nil {
			finalAmount = *in.Amount
		}
		withContract := s.deps.Features.IsEnabled(c.Request.Context(), "commerce.salesContract")
		if withContract && finalAmount <= 0 {
			return errRenewalAmount
		}

		checksJSON, _ := json.Marshal([]bool{true, true})
		extra := strings.TrimSpace(row.Extra)
		if !strings.Contains(extra, "已确认续约成单") {
			if extra == "" {
				extra = "双项核验通过 · 已确认续约成单"
			} else {
				extra = extra + " · 已确认续约成单"
			}
		}

		patch := map[string]any{
			"win_status":     "必签",
			"stage":          "已签约",
			"progress":       100,
			"renewal_checks": string(checksJSON),
			"extra":          extra,
			"updated_at":     now,
		}
		if in.Amount != nil {
			patch["estimated_amount"] = *in.Amount
		}
		res := s.scoped(tx, u, "op_renewal_projects").Where("id=?", id).Updates(patch)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected == 0 {
			return gorm.ErrRecordNotFound
		}

		if withContract {
			if u.ID != row.OwnerID || !s.deps.Perm.HasAction(c.Request.Context(), u, "commerce.salesContract", "edit") {
				return errContractDenied
			}
			contractID := uuid.NewString()
			contractCode, err = commerce.NextNumber(tx, "renewal_contract", now, buildRenewalContractNo(row.RenewalNo))
			if err != nil {
				return err
			}
			brand := NormalizeVendorBrand(row.VendorBrand)
			title := strings.TrimSpace(row.CustomerName + " " + brand + " 续约合同")
			created := tx.Exec(`INSERT INTO com_sales_contracts
 (id,contract_no,title,project_id,customer_id,customer_name,owner_id,owner_name,dept_id,brand,contract_mode,total_amount,fulfillment_node,progress_pct,status)
 VALUES (?,?,?,?,?,?,?,?,?,?,'自产',?,'待审批',10,'待审批')
 ON CONFLICT (contract_no) DO NOTHING`,
				contractID, contractCode, title, row.ID, row.CustomerID, row.CustomerName,
				row.OwnerID, row.OwnerName, row.DeptID, brand, finalAmount)
			if created.Error != nil {
				return created.Error
			}
			if created.RowsAffected == 0 {
				return errContractExists
			}
			// The renewal is priced as one service package; its equipment remains in op_renewal_items.
			if err := tx.Exec(`INSERT INTO com_sales_contract_items(id,contract_id,product_name,quantity,unit_price)
                SELECT ?,id,?,1,total_amount FROM com_sales_contracts WHERE id=?`, uuid.NewString(), brand+" 维保续费", contractID).Error; err != nil {
				return err
			}
			instance, err := workflow.StartInTx(tx, s.deps, u, workflow.StartRequest{
				TemplateCode: "wf_sales_contract", Title: title, RelatedBizType: "salesContract", RelatedBizID: contractID,
				Amount: json.Number(strconv.FormatFloat(finalAmount, 'f', 2, 64)),
			})
			if err != nil {
				return err
			}
			workflowID = instance.ID
		}
		return nil
	})
	if errors.Is(err, errChecksIncomplete) || errors.Is(err, errRenewalAmount) {
		response.BadRequest(c, err.Error())
		return
	}
	if failed(c, err) {
		return
	}

	data := gin.H{
		"id":           id,
		"contractCode": contractCode,
		"workflowId":   workflowID,
		"confirmedAt":  now.Format(time.RFC3339),
		"winStatus":    "必签",
		"stage":        "已签约",
		"progress":     100,
	}
	s.audit(c, "renewals.confirm_win", id, data)
	response.OK(c, data)
}

func (s service) updateRenewal(c *gin.Context) {
	var in struct {
		Progress           *int     `json:"progress"`
		RenewalChecks      []bool   `json:"renewalChecks"`
		Extra              *string  `json:"extra"`
		WinStatus          string   `json:"winStatus"`
		Status             string   `json:"status"`
		Stage              *string  `json:"stage"`
		EstimatedAmount    *float64 `json:"estimatedAmount,omitempty"`
		Amount             *float64 `json:"amount,omitempty"`
		ExpiryDate         *string  `json:"expiryDate,omitempty"`
		SNCode             *string  `json:"snCode,omitempty"`
		LinkedContractCode *string  `json:"linkedContractCode,omitempty"`
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请检查续费信息")
		return
	}
	if in.WinStatus == "" {
		in.WinStatus = in.Status
	}
	patch := map[string]any{}
	switch in.WinStatus {
	case "必签", "可控", "参与":
		patch["win_status"] = in.WinStatus
	case "":
	default:
		response.BadRequest(c, "续费池无效")
		return
	}
	if in.Progress != nil {
		if *in.Progress == 100 {
			response.BadRequest(c, "请通过确认续签完成赢单")
			return
		}
		if *in.Progress < 0 || *in.Progress > 100 {
			response.BadRequest(c, "进度应在 0 到 100 之间")
			return
		}
		patch["progress"] = *in.Progress
		if stage := map[int]string{30: "初谈摸底", 60: "方案报价", 85: "预算锁定"}[*in.Progress]; stage != "" {
			patch["stage"] = stage
		}
	}
	if in.RenewalChecks != nil {
		if len(in.RenewalChecks) != 2 {
			response.BadRequest(c, "请检查续费核验项")
			return
		}
		checks, _ := json.Marshal(in.RenewalChecks)
		patch["renewal_checks"] = string(checks)
	}
	if in.Extra != nil {
		patch["extra"] = strings.TrimSpace(*in.Extra)
	}
	if in.Stage != nil {
		stage := strings.TrimSpace(*in.Stage)
		switch stage {
		case "已弃续", "已合并":
			response.BadRequest(c, "请通过弃续或合并操作归档")
			return
		case "已签约", "已续签", "续签成功", "签约", "成交", "已成交", "已续费":
			response.BadRequest(c, "请通过确认续签完成赢单")
			return
		}
		if stage == "" {
			response.BadRequest(c, "请填写续费阶段")
			return
		}
		patch["stage"] = stage
	}
	if in.ExpiryDate != nil {
		if _, err := time.Parse(time.DateOnly, *in.ExpiryDate); err != nil {
			response.BadRequest(c, "到期日期无效")
			return
		}
		patch["service_end"] = *in.ExpiryDate
	}
	if in.SNCode != nil {
		patch["sn_code"] = strings.TrimSpace(*in.SNCode)
	}
	if in.LinkedContractCode != nil {
		patch["orig_contract_no"] = strings.TrimSpace(*in.LinkedContractCode)
	}
	if in.Amount != nil {
		in.EstimatedAmount = in.Amount
	}
	if in.EstimatedAmount != nil {
		if !s.showAmount(c) {
			response.Forbidden(c, "无权修改续费金额")
			return
		}
		if !validRenewalAmount(*in.EstimatedAmount) {
			response.BadRequest(c, "请检查续费金额")
			return
		}
		patch["estimated_amount"] = *in.EstimatedAmount
	}
	if len(patch) == 0 {
		response.BadRequest(c, "请选择要更新的内容")
		return
	}
	id := c.Param("id")
	now := time.Now()
	patch["updated_at"] = now
	q := s.scoped(s.db(c), shared.CurrentUser(c), "op_renewal_projects").Where("id=?", id).Where(notArchived)
	if len(patch) != 2 || in.Extra == nil {
		q = q.Where("stage <> ?", "已签约")
	}
	result := q.Updates(patch)
	if failed(c, result.Error) {
		return
	}
	if result.RowsAffected == 0 {
		var row renewal
		if failed(c, s.scoped(s.db(c), shared.CurrentUser(c), "op_renewal_projects").
			Select("stage").Where("id=?", id).Take(&row).Error) {
			return
		}
		if row.Stage == "已弃续" || row.Stage == "已合并" {
			failed(c, errRenewalArchived)
			return
		}
		if row.Stage == "已签约" {
			response.Fail(c, http.StatusConflict, 40902, "已签约的续费项目仅能更新备注")
			return
		}
		response.NotFound(c, "未找到续费项目")
		return
	}
	s.audit(c, "renewals.update", id, patch)
	response.OK(c, gin.H{"id": id, "updatedAt": now, "patch": in})
}

func (s service) vendorMatrix(c *gin.Context) {
	by := c.DefaultQuery("sortBy", "contract")
	switch by {
	case "contract", "pipeline", "customer", "asset":
	default:
		response.BadRequest(c, "排序方式无效")
		return
	}
	rows, err := s.matrix(s.db(c), shared.CurrentUser(c), by)
	if failed(c, err) {
		return
	}
	details := []brandDetail{}
	counts := map[string]int{"all": 0, "contract": 0, "asset": 0, "productOp": 0}
	brand, source := NormalizeVendorBrand(c.Query("brand")), c.Query("sourceType")
	keyword := strings.ToLower(strings.TrimSpace(c.Query("keyword")))
	customers := map[string]bool{}
	var active, qty, expiring int
	var signed, pipeline float64
	for _, v := range rows {
		if v.ContractCount+v.PipelineCount+v.CustomerCount > 0 {
			active++
		}
		qty += v.AssetCount
		expiring += v.ExpiringAssetCount
		if v.ContractAmountWan != nil {
			signed += *v.ContractAmountWan
		}
		if v.PipelineAmountWan != nil {
			pipeline += *v.PipelineAmountWan
		}
		for name := range v.Customers {
			customers[name] = true
		}
		var list []brandDetail
		if failed(c, json.Unmarshal([]byte(v.Details), &list)) {
			return
		}
		for _, d := range list {
			kind := d.SourceType

			if brand != "" && brand != v.Brand {
				continue
			}
			if keyword != "" && !strings.Contains(strings.ToLower(d.Customer+" "+d.Title+" "+d.Code+" "+d.SNCode+" "+d.ContractCode+" "+d.Owner), keyword) {
				continue
			}
			counts["all"]++
			counts[kind]++
			if source != "" && source != "all" && source != kind {
				continue
			}
			d.Brand = v.Brand
			details = append(details, d)
		}
	}
	summary := gin.H{"totalVendors": len(rows), "activeVendors": active, "totalCustomers": len(customers), "totalAssetQty": qty, "expiringAssetCount": expiring}
	if s.showAmount(c) {
		summary["totalContractWan"] = signed
		summary["totalPipelineWan"] = pipeline
	} else {
		summary["totalContractWan"] = nil
		summary["totalPipelineWan"] = nil
	}
	response.OK(c, gin.H{"vendors": rows, "detailRows": details, "sourceCounts": counts, "summary": summary})
}

func (s service) brandActions(c *gin.Context) {
	var in struct {
		ActionType string      `json:"actionType"`
		RequestKey string      `json:"idempotencyKey"`
		Items      []brandItem `json:"items"`
	}
	if c.ShouldBindJSON(&in) != nil || len(in.Items) == 0 {
		response.BadRequest(c, "请选择原厂客户明细")
		return
	}
	target := map[string]string{"lead": "sales.leads", "operate": matrixFeature, "ticket": "consign.ticket400"}[in.ActionType]
	if target == "" {
		response.BadRequest(c, "请选择转换方式")
		return
	}
	ctx, u := c.Request.Context(), shared.CurrentUser(c)
	if !s.deps.Features.IsEnabled(ctx, target) || !s.deps.Perm.HasAction(ctx, u, target, "create") {
		response.Forbidden(c, "无权创建目标记录")
		return
	}
	key := strings.TrimSpace(in.RequestKey)
	if header := strings.TrimSpace(c.GetHeader("Idempotency-Key")); header != "" {
		if key != "" && key != header {
			response.BadRequest(c, "提交标识不一致")
			return
		}
		key = header
	}
	if len(key) > 256 {
		response.BadRequest(c, "提交标识过长")
		return
	}
	ids, err := s.convert(s.db(c), u, in.ActionType, in.Items, key)
	if failed(c, err) {
		return
	}
	data := gin.H{"actionType": in.ActionType, "processedCount": len(ids), "createdIds": ids, "message": "已创建"}
	s.audit(c, "brand.convert", "", data)
	response.OK(c, data)
}

func (s service) customerOps(c *gin.Context) {
	q := s.scoped(s.db(c), shared.CurrentUser(c), "op_customer_operations")
	q = listFilters(c, q, "customer_name,title,operation_no")
	if stage := c.Query("stage"); stage != "" {
		q = q.Where("stage=?", stage)
	}
	rows := []customerOp{}
	if failed(c, q.Order("updated_at DESC,id").Find(&rows).Error) {
		return
	}
	show := s.showAmount(c)
	legacy := strings.HasSuffix(c.Request.URL.Path, "/customer-operations")
	items := []gin.H{}
	for i := range rows {
		row := &rows[i]
		if !show {
			row.EstimatedAmount = nil
		}
		if legacy {
			items = append(items, gin.H{"id": row.ID, "code": row.OperationNo, "title": row.Title, "customer": row.CustomerName,
				"extra": row.Note, "progress": row.Progress, "brand": row.VendorBrand, "status": row.Stage, "owner": row.OwnerName, "amount": row.EstimatedAmount, "date": row.CreatedAt.Format(time.DateOnly)})
		}
	}
	if legacy {
		response.OK(c, items)
		return
	}
	response.OK(c, rows)
}

func (s service) createOp(c *gin.Context) {
	var in struct {
		CustomerID      string   `json:"customerId"`
		Title           string   `json:"title"`
		VendorBrand     string   `json:"vendorBrand"`
		EstimatedAmount float64  `json:"estimatedAmount"`
		Amount          *float64 `json:"amount"`
		Brand           string   `json:"brand"`
		Note            string   `json:"note"`
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请检查经营机会")
		return
	}
	if in.Amount != nil {
		in.EstimatedAmount = *in.Amount
	}
	if in.VendorBrand == "" {
		in.VendorBrand = in.Brand
	}
	if in.CustomerID == "" || strings.TrimSpace(in.Title) == "" || in.EstimatedAmount < 0 || in.EstimatedAmount >= 1e16 {
		response.BadRequest(c, "请检查客户、机会名称和金额")
		return
	}
	db, u := s.db(c), shared.CurrentUser(c)
	var customer struct{ Name string }
	if failed(c, s.scoped(db, u, "crm_customers").Select("name").Where("id=?", in.CustomerID).Take(&customer).Error) {
		return
	}
	op := newCustomerOp(u, in.CustomerID, customer.Name, in.VendorBrand, strings.TrimSpace(in.Title), &in.EstimatedAmount)
	op.Note = strings.TrimSpace(in.Note)
	if failed(c, db.Table("op_customer_operations").Create(&op).Error) {
		return
	}
	s.audit(c, "customer.create", op.ID, gin.H{"customerId": in.CustomerID})
	if !s.showAmount(c) {
		op.EstimatedAmount = nil
	}
	response.OK(c, op)
}

func (s service) updateOp(c *gin.Context) {
	var in struct {
		ID              string   `json:"id"`
		Stage           string   `json:"stage"`
		Note            *string  `json:"note"`
		Progress        *int     `json:"progress"`
		Title           *string  `json:"title"`
		VendorBrand     *string  `json:"vendorBrand"`
		Brand           *string  `json:"brand"`
		Amount          *float64 `json:"amount"`
		EstimatedAmount *float64 `json:"estimatedAmount"`
	}
	if c.ShouldBindJSON(&in) != nil || (strings.HasSuffix(c.FullPath(), "/stage") && in.Stage == "") {
		response.BadRequest(c, "请选择经营阶段")
		return
	}
	if id := c.Param("id"); id != "" {
		in.ID = id
	}
	if in.ID == "" {
		response.BadRequest(c, "请选择经营机会")
		return
	}
	db := s.db(c)
	q := s.scoped(db, shared.CurrentUser(c), "op_customer_operations").Where("id=?", in.ID)
	var op customerOp
	if failed(c, q.Session(&gorm.Session{}).Select("stage").Take(&op).Error) {
		return
	}
	patch := map[string]any{}
	if in.Stage != "" && !validTransition(op.Stage, in.Stage) {
		response.BadRequest(c, "当前机会无法转入该阶段")
		return
	}
	if in.Stage != "" {
		patch["stage"] = in.Stage
		patch["progress"] = nil
	} else {
		in.Stage = op.Stage
	}
	if in.Progress != nil {
		if *in.Progress < 0 || *in.Progress > 100 || (in.Stage == "机会成交" && *in.Progress != 100) || (in.Stage == "机会关闭" && *in.Progress != 0) || (*in.Progress == 100 && in.Stage != "机会成交") {
			response.BadRequest(c, "请核对经营阶段与进度")
			return
		}
		patch["progress"] = *in.Progress
	}
	if in.Note != nil {
		patch["note"] = strings.TrimSpace(*in.Note)
	}
	if in.Title != nil {
		if strings.TrimSpace(*in.Title) == "" {
			response.BadRequest(c, "请填写机会名称")
			return
		}
		patch["title"] = strings.TrimSpace(*in.Title)
	}
	if in.VendorBrand == nil {
		in.VendorBrand = in.Brand
	}
	if in.VendorBrand != nil {
		patch["vendor_brand"] = NormalizeVendorBrand(*in.VendorBrand)
	}
	if in.Amount == nil {
		in.Amount = in.EstimatedAmount
	}
	if in.Amount != nil {
		if !s.showAmount(c) {
			response.Forbidden(c, "无权修改金额")
			return
		}
		if *in.Amount < 0 || *in.Amount >= 1e16 {
			response.BadRequest(c, "请检查金额")
			return
		}
		patch["estimated_amount"] = *in.Amount
	}
	if len(patch) == 0 {
		response.BadRequest(c, "请选择要更新的内容")
		return
	}
	now := time.Now()
	patch["updated_at"] = now
	result := q.Where("stage=?", op.Stage).Updates(patch)
	if failed(c, result.Error) {
		return
	}
	if result.RowsAffected == 0 {
		response.Fail(c, http.StatusConflict, 40902, "阶段已变更，请刷新")
		return
	}
	s.audit(c, "customer.update", in.ID, gin.H{"from": op.Stage, "changes": patch})
	response.OK(c, gin.H{"id": in.ID, "stage": in.Stage, "updatedAt": now})
}

// The original service period and serial number must remain traceable after a renewal is edited.
func (s service) renewalItems(c *gin.Context) {
	db := s.db(c)
	var id string
	if failed(c, s.scoped(db, shared.CurrentUser(c), "op_renewal_projects").Select("id").Where("id=?", c.Param("id")).Take(&id).Error) {
		return
	}
	rows := []struct {
		AssetID      string `json:"assetId"`
		ProductModel string `json:"productModel"`
		SNCode       string `json:"snCode" gorm:"column:sn_code"`
		GatewayID    string `json:"gatewayId"`
		ServiceStart string `json:"serviceStart"`
		ServiceEnd   string `json:"serviceEnd"`
		Quantity     int    `json:"quantity"`
	}{}
	if failed(c, db.Table("op_renewal_items").Select("asset_id, product_model, sn_code, gateway_id, service_start::text, service_end::text, quantity").Where("renewal_id=?", id).Order("asset_id").Find(&rows).Error) {
		return
	}
	response.OK(c, gin.H{"items": rows})
}
