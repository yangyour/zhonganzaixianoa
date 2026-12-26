package operation

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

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
	case errors.Is(err, errBusy):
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
	q := s.scoped(s.db(c), shared.CurrentUser(c), "op_renewal_projects")
	q = listFilters(c, q, "customer_name,renewal_no,sn_code,orig_contract_no")
	if pool := c.Query("pool"); pool != "" {
		q = q.Where("win_status=?", pool)
	}
	bucket := c.Query("expiryBucket")
	switch bucket {
	case "":
		switch c.Query("expiryFilter") {
		case "已过保":
			bucket = "expired"
		case "30天内", "60天内", "90天内":
			days := map[string]int{"30天内": 30, "60天内": 60, "90天内": 90}[c.Query("expiryFilter")]
			q = q.Where("service_end BETWEEN "+today+" AND "+today+"+?::integer", days)
		}
	case "expired", "30d", "60d", "90d":
	default:
		response.BadRequest(c, "到期区间无效")
		return
	}
	if bucket == "expired" {
		q = q.Where("service_end<" + today)
	} else if bucket != "" {
		limits := map[string][2]int{"30d": {0, 30}, "60d": {31, 60}, "90d": {61, 90}}[bucket]
		q = q.Where("service_end BETWEEN "+today+"+?::integer AND "+today+"+?::integer", limits[0], limits[1])
	}
	rows := []renewal{}
	err := q.Select(`id,renewal_no,asset_id,target_year,customer_id,customer_name,orig_contract_no,vendor_brand,
 progress,renewal_checks,extra,sn_code,service_end::text AS service_end,win_status,stage,estimated_amount,sum(estimated_amount) OVER (PARTITION BY win_status) AS pool_amount,owner_id,owner_name,dept_id,
 service_end-` + today + ` AS days_to_expiry`).Order("service_end,id").Find(&rows).Error
	if failed(c, err) {
		return
	}
	show := s.showAmount(c)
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
	board := strings.HasSuffix(c.Request.URL.Path, "/board")
	items := []gin.H{}
	for _, row := range rows {
		row.ExpiryBucket = expiryBucket(row.DaysToExpiry)
		row.VendorBrand = NormalizeVendorBrand(row.VendorBrand)
		p := pools[row.WinStatus]
		if show {
			p.Amount = row.PoolAmount
		} else {
			row.EstimatedAmount = nil
		}
		if board {
			items = append(items, gin.H{"id": row.ID, "code": row.RenewalNo, "customer": row.CustomerName, "owner": row.OwnerName,
				"title": row.VendorBrand + " 维保续费", "brand": row.VendorBrand, "status": row.WinStatus, "amount": row.EstimatedAmount,
				"date": row.ServiceEnd, "expiryDate": row.ServiceEnd, "daysToExpiry": row.DaysToExpiry, "snCode": row.SNCode, "linkedContractCode": row.OrigContractNo, "progress": row.Progress, "renewalChecks": row.RenewalChecks, "extra": row.Extra})
			continue
		}
		p.Count++
		p.Items = append(p.Items, row)
	}
	if board {
		response.OK(c, items)
		return
	}
	response.OK(c, gin.H{"pools": pools, "total": len(rows)})
}

func (s service) updateRenewal(c *gin.Context) {
	var in struct {
		Progress        *int     `json:"progress"`
		RenewalChecks   []bool   `json:"renewalChecks"`
		Extra           *string  `json:"extra"`
		WinStatus       string   `json:"winStatus"`
		Status          string   `json:"status"`
		Stage           *string  `json:"stage"`
		EstimatedAmount *float64 `json:"estimatedAmount"`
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
		if *in.Progress < 0 || *in.Progress > 100 {
			response.BadRequest(c, "进度应在 0 到 100 之间")
			return
		}
		patch["progress"] = *in.Progress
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
		if stage == "" {
			response.BadRequest(c, "请填写续费阶段")
			return
		}
		patch["stage"] = stage
	}
	if in.EstimatedAmount != nil {
		if *in.EstimatedAmount < 0 || *in.EstimatedAmount >= 1e16 {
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
	result := s.scoped(s.db(c), shared.CurrentUser(c), "op_renewal_projects").Where("id=?", id).Updates(patch)
	if failed(c, result.Error) {
		return
	}
	if result.RowsAffected == 0 {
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
			pipeline += *v.PipelineAmountWan
		}
		var list []brandDetail
		if failed(c, json.Unmarshal([]byte(v.Details), &list)) {
			return
		}
		for _, d := range list {
			kind := d.SourceType
			if kind == "asset" {
				customers[d.CustomerID] = true
			}
			if brand != "" && brand != v.Brand {
				continue
			}
			if keyword != "" && !strings.Contains(strings.ToLower(d.Customer+" "+d.Title+" "+d.Code), keyword) {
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
	}
	response.OK(c, gin.H{"vendors": rows, "detailRows": details, "sourceCounts": counts, "summary": summary})
}

func (s service) brandActions(c *gin.Context) {
	var in struct {
		ActionType string      `json:"actionType"`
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
	ids, err := s.convert(s.db(c), u, in.ActionType, in.Items)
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
				"brand": row.VendorBrand, "status": row.Stage, "owner": row.OwnerName, "amount": row.EstimatedAmount, "date": row.CreatedAt.Format(time.DateOnly)})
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
		CustomerID      string  `json:"customerId"`
		Title           string  `json:"title"`
		VendorBrand     string  `json:"vendorBrand"`
		EstimatedAmount float64 `json:"estimatedAmount"`
	}
	if c.ShouldBindJSON(&in) != nil || in.CustomerID == "" || strings.TrimSpace(in.Title) == "" || in.EstimatedAmount < 0 || in.EstimatedAmount >= 1e16 {
		response.BadRequest(c, "请检查客户、机会名称和金额")
		return
	}
	db, u := s.db(c), shared.CurrentUser(c)
	var customer struct{ Name string }
	if failed(c, s.scoped(db, u, "crm_customers").Select("name").Where("id=?", in.CustomerID).Take(&customer).Error) {
		return
	}
	op := newCustomerOp(u, in.CustomerID, customer.Name, in.VendorBrand, strings.TrimSpace(in.Title), &in.EstimatedAmount)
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
		ID    string `json:"id"`
		Stage string `json:"stage"`
	}
	if c.ShouldBindJSON(&in) != nil || in.Stage == "" {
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
	if !validTransition(op.Stage, in.Stage) {
		response.BadRequest(c, "当前机会无法转入该阶段")
		return
	}
	now := time.Now()
	result := q.Where("stage=?", op.Stage).Updates(map[string]any{"stage": in.Stage, "updated_at": now})
	if failed(c, result.Error) {
		return
	}
	if result.RowsAffected == 0 {
		response.Fail(c, http.StatusConflict, 40902, "阶段已变更，请刷新")
		return
	}
	s.audit(c, "customer.stage", in.ID, gin.H{"from": op.Stage, "to": in.Stage})
	response.OK(c, gin.H{"id": in.ID, "stage": in.Stage, "updatedAt": now})
}
