package operation

import (
	"context"
	"encoding/json"
	"errors"
	"sort"
	"time"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

const today = "(now() AT TIME ZONE 'Asia/Shanghai')::date"

func (s service) scoped(db *gorm.DB, u *shared.AuthUser, table string) *gorm.DB {
	cols := shared.ScopeColumns{OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "owner_id", AfterSalesCol: "owner_id", CollabArrayCol: "collaborators"}
	if table == "sal_projects" || table == "crm_customers" {
		cols.PreSalesCol = "pre_sales_owner_id"
		cols.AfterSalesCol = "delivery_owner_id"
	}
	return s.deps.Perm.ApplyDataScope(db.Table(table), u, cols)
}

// 与 M06 一致，资产随客户移交，以当前客户归属决定可见性。
func (s service) assets(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	return db.Table("crm_customer_assets").Where("customer_id IN (?)", s.scoped(db, u, "crm_customers").Select("id"))
}

var errBusy = errors.New("续费扫描正在进行")
var releaseLock = redis.NewScript(`if redis.call("get",KEYS[1]) == ARGV[1] then return redis.call("del",KEYS[1]) end return 0`)

// GenerateRenewals 供每日调度调用。手工触发另外限制到操作人的可见资产。
func GenerateRenewals(ctx context.Context, deps *shared.Deps) (int64, error) {
	if deps.Features == nil || !deps.Features.IsEnabled(ctx, renewalFeature) || !deps.Features.IsEnabled(ctx, "basics.asset") {
		return 0, nil
	}
	return service{deps}.generate(ctx, nil)
}

func (s service) generate(ctx context.Context, u *shared.AuthUser) (int64, error) {
	d := s.deps
	if d.Redis == nil || d.Cfg == nil {
		return 0, errors.New("续费锁不可用")
	}
	key, token := d.RedisKey("cron:renewal_lock"), uuid.NewString()
	ok, err := d.Redis.SetNX(ctx, key, token, 5*time.Minute).Result()
	if err != nil {
		return 0, err
	}
	if !ok {
		return 0, errBusy
	}
	defer func() {
		cleanup, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		releaseLock.Run(cleanup, d.Redis, []string{key}, token)
	}()
	db := d.DB.WithContext(ctx)
	assets := db.Table("crm_customer_assets")
	if u != nil {
		assets = s.assets(db, u)
	}
	return generateFromAssets(db, assets)
}

// GenerateContractRenewals 仅处理已鉴权合同对应且当前用户可见的维保设备。
func GenerateContractRenewals(db *gorm.DB, deps *shared.Deps, u *shared.AuthUser, customerID, contractNo string) (int64, error) {
	return generateFromAssets(db, service{deps}.assets(db, u).Where("customer_id=? AND contract_no=?", customerID, contractNo))
}

func generateFromAssets(db, assets *gorm.DB) (int64, error) {
	// 目标年度取到期年份。同一设备跨年反复扫描，也只生成一个续费单。
	days, err := RenewalNoticeDays(db)
	if err != nil {
		return 0, err
	}
	// Asset owner fields can predate a CRM handover. Always assign to the current owner.
	result := db.Exec(brandNamesSQL+`, due AS (
 SELECT a.*,c.owner_id AS current_owner,coalesce(nullif(c.dept_id,''),a.dept_id) AS current_dept,
        c.name AS current_customer,coalesce(nullif(c.owner_name,''),u.name,'') AS current_name,
        coalesce(v.display_name,a.vendor_brand) AS brand
 FROM (?) a JOIN crm_customers c ON c.id=a.customer_id AND c.owner_id<>''
 LEFT JOIN sys_users u ON u.id=c.owner_id
 LEFT JOIN names v ON v.name=lower(btrim(a.vendor_brand))
 WHERE a.service_start<=`+today+` AND a.service_end BETWEEN `+today+` AND `+today+` + ?::int
 ), added AS (
 INSERT INTO op_renewal_projects
 (id,renewal_no,asset_id,target_year,customer_id,customer_name,orig_contract_no,vendor_brand,
 sn_code,service_end,owner_id,owner_name,dept_id)
 SELECT gen_random_uuid()::text,'XF-'||to_char(a.service_end,'YYYY')||'-'||gen_random_uuid()::text,
 a.id,extract(year FROM a.service_end)::int,a.customer_id,a.current_customer,a.contract_no,
 a.brand,coalesce(nullif(a.sn_code,''),a.gateway_id),a.service_end,a.current_owner,a.current_name,a.current_dept
 FROM due a ORDER BY a.id ON CONFLICT (asset_id,target_year) DO NOTHING RETURNING id,asset_id
 )
 INSERT INTO op_renewal_items(renewal_id,asset_id,product_model,quantity,service_start,service_end,sn_code,gateway_id)
 SELECT n.id,d.id,d.product_model,d.quantity,d.service_start,d.service_end,d.sn_code,d.gateway_id
 FROM added n JOIN due d ON d.id=n.asset_id`, assets, days)
	return result.RowsAffected, result.Error
}

// 对同一品牌的大小写与重复别名只保留一条映射，避免重复累计。
const brandNamesSQL = `WITH names AS (
 SELECT DISTINCT ON (lower(btrim(alias))) vendor_code,display_name,lower(btrim(alias)) AS name
 FROM sys_upstream_vendors v, LATERAL jsonb_array_elements_text(aliases_json || jsonb_build_array(display_name,vendor_code)) AS t(alias)
 WHERE coalesce((to_jsonb(v)->>'enabled')::boolean,true)
 ORDER BY lower(btrim(alias)),sort_order,vendor_code
)`

// 分别聚合后再连接原厂字典。多品牌商机沿用销售漏斗口径，优先按产品小计归属，
// 无产品明细时仅将整单计入首个品牌，避免重复记账。
const matrixSQL = brandNamesSQL + `, contracts AS (
 SELECT n.vendor_code,count(*) AS contract_count,sum(c.total_amount) AS signed,
 jsonb_agg(DISTINCT c.customer_name) AS names,
 jsonb_agg(jsonb_build_object('sourceType','contract','sourceLabel','销售合同','id',c.id,
 'code',c.contract_no,'contractCode',c.contract_no,'customerId',c.customer_id,'customer',c.customer_name,
 'title',c.title,'amount',CASE WHEN ? THEN c.total_amount END,'status',c.status,
 'owner',c.owner_name,'date',to_char(c.created_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD')) ORDER BY c.id) AS details
 FROM (?) c JOIN names n ON n.name=lower(btrim(c.brand)) GROUP BY n.vendor_code
), projects AS (
 SELECT n.vendor_code,count(DISTINCT p.id) AS pipeline_count,sum(coalesce(i.subtotal,p.expected_amount)) AS pipeline,
 jsonb_agg(DISTINCT p.customer_name) AS names
 FROM (?) p LEFT JOIN sal_project_products i ON i.project_id=p.id
 JOIN names n ON n.name=lower(btrim(coalesce(i.vendor_brand,p.vendor_brands_json->>0)))
 GROUP BY n.vendor_code
), operations AS (
 SELECT n.vendor_code,count(*) AS op_count,sum(o.estimated_amount) AS op_amount,
 jsonb_agg(DISTINCT o.customer_name) AS names,
 jsonb_agg(jsonb_build_object('sourceType','productOp','sourceLabel','经营跟进','id',o.id,
 'code',o.operation_no,'customerId',o.customer_id,'customer',o.customer_name,'owner',o.owner_name,
 'title',o.title,'status',o.stage,'date',to_char(o.created_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD'),
 'amount',CASE WHEN ? THEN o.estimated_amount END) ORDER BY o.id) AS details
 FROM (?) o JOIN names n ON n.name=lower(btrim(o.vendor_brand)) GROUP BY n.vendor_code
), assets AS (
 SELECT n.vendor_code,jsonb_agg(DISTINCT a.customer_name) AS names,
 sum(a.quantity) FILTER (WHERE ` + today + ` BETWEEN a.service_start AND a.service_end) AS qty,
 sum(a.quantity) FILTER (WHERE a.service_start<=` + today + ` AND a.service_end BETWEEN ` + today + ` AND ` + today + `+?::int) AS expiring,
 jsonb_agg(jsonb_build_object('sourceType','asset','sourceLabel','客户资产','id',a.id,
 'code',coalesce(nullif(a.sn_code,''),a.gateway_id),'snCode',a.sn_code,'contractCode',a.contract_no,
 'customerId',a.customer_id,'customer',a.customer_name,'owner',coalesce(u.name,''),'title',a.product_model,
 'spec',a.product_model,'qty',a.quantity,'date',to_char(a.service_end,'YYYY-MM-DD'),
 'status',CASE WHEN a.service_end<` + today + ` THEN '已过保' WHEN a.service_start>` + today + ` THEN '未生效' ELSE '在保' END)
 ORDER BY a.id) AS details
 FROM (?) a JOIN names n ON n.name=lower(btrim(a.vendor_brand)) LEFT JOIN sys_users u ON u.id=a.owner_id
 GROUP BY n.vendor_code
)
SELECT v.vendor_code,v.display_name AS brand,v.sort_order,v.required_certs_count,
 coalesce((to_jsonb(v)->>'is_strategic')::boolean,false) AS is_strategic,
 CASE WHEN ? THEN v.tier_target_amount END AS tier_target_amount,
 CASE WHEN ? THEN coalesce(signed,0) END AS contract_amount,
 CASE WHEN ? THEN coalesce(pipeline,0)+coalesce(op_amount,0) END AS pipeline_amount,
 coalesce(contract_count,0) AS contract_count,coalesce(pipeline_count,0)+coalesce(op_count,0) AS pipeline_count,
 (coalesce(c.names,'[]') || coalesce(p.names,'[]') || coalesce(a.names,'[]') || coalesce(o.names,'[]'))::text AS customer_names,coalesce(qty,0) AS asset_count,coalesce(expiring,0) AS expiring_asset_count,
 (coalesce(c.details,'[]') || coalesce(a.details,'[]') || coalesce(o.details,'[]'))::text AS details
FROM sys_upstream_vendors v LEFT JOIN contracts c USING (vendor_code)
 LEFT JOIN projects p USING (vendor_code) LEFT JOIN assets a USING (vendor_code) LEFT JOIN operations o USING (vendor_code)
WHERE coalesce((to_jsonb(v)->>'enabled')::boolean,true)
 ORDER BY v.sort_order,v.vendor_code`

func (s service) contracts(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	return s.scoped(db, u, "com_sales_contracts").Where("status IN ?", []string{"已签约", "已生效", "履约中", "已完成"})
}

func (s service) matrix(db *gorm.DB, u *shared.AuthUser, by string) ([]vendor, error) {
	show := s.deps.Perm.HasAction(db.Statement.Context, u, "field", "unmaskAmount")
	projects := s.scoped(db, u, "sal_projects").Where("stage_active AND stage NOT IN ('4-1','lost')")
	operations := s.scoped(db, u, "op_customer_operations").Where("stage NOT IN ('机会成交','机会关闭')")
	if !s.deps.Perm.HasAction(db.Statement.Context, u, matrixFeature, "view") {
		operations = operations.Where("false")
	}
	var rows []vendor
	days, err := RenewalNoticeDays(db)
	if err != nil {
		return nil, err
	}
	err = db.Raw(matrixSQL, show, s.contracts(db, u), projects, show, operations, days, s.assets(db, u), show, show, show).Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	for i := range rows {
		var names []string
		if err := json.Unmarshal([]byte(rows[i].CustomerNames), &names); err != nil {
			return nil, err
		}
		rows[i].Customers = map[string]bool{}
		for _, name := range names {
			if name != "" {
				rows[i].Customers[name] = true
			}
		}
		rows[i].CustomerCount = len(rows[i].Customers)
	}
	sortMatrix(rows, by)
	return rows, err
}

func sortMatrix(rows []vendor, by string) {
	for i := range rows {
		v := &rows[i]
		if v.ContractAmount != nil && v.PipelineAmount != nil {
			signed, pipeline := *v.ContractAmount/10000, *v.PipelineAmount/10000
			v.ContractAmountWan, v.PipelineAmountWan = &signed, &pipeline
		}
	}
	sort.SliceStable(rows, func(i, j int) bool {
		a, b := rows[i], rows[j]
		switch by {
		case "asset":
			if a.AssetCount != b.AssetCount {
				return a.AssetCount > b.AssetCount
			}
		case "customer":
			if a.CustomerCount != b.CustomerCount {
				return a.CustomerCount > b.CustomerCount
			}
		case "pipeline":
			if a.PipelineAmount != nil && b.PipelineAmount != nil && *a.PipelineAmount != *b.PipelineAmount {
				return *a.PipelineAmount > *b.PipelineAmount
			}
		}
		if a.ContractAmount != nil && b.ContractAmount != nil && *a.ContractAmount != *b.ContractAmount {
			return *a.ContractAmount > *b.ContractAmount
		}
		if a.PipelineAmount != nil && b.PipelineAmount != nil && *a.PipelineAmount != *b.PipelineAmount {
			return *a.PipelineAmount > *b.PipelineAmount
		}
		return a.SortOrder < b.SortOrder
	})
}

func newCustomerOp(u *shared.AuthUser, customerID, name, brand, title string, amount *float64) customerOp {
	id := uuid.NewString()
	return customerOp{ID: id, OperationNo: "JY-" + id, Title: title, CustomerID: customerID, CustomerName: name,
		VendorBrand: NormalizeVendorBrand(brand), Stage: "机会分析", EstimatedAmount: amount, OwnerID: u.ID, OwnerName: u.Name, DeptID: u.DeptID}
}

// 只接受来源主键。客户、品牌和设备均从有权查看的原始记录读取。
func (s service) convert(db *gorm.DB, u *shared.AuthUser, action string, items []brandItem, key string) ([]string, error) {
	ids := map[string][]string{}
	seen := map[brandItem]bool{}
	for _, item := range items {
		if item.SourceType == "" {
			item.SourceType = "asset"
		}
		if item.ID == "" || (item.SourceType != "asset" && item.SourceType != "contract" && item.SourceType != "productOp") {
			return nil, errInvalidItem
		}
		if !seen[item] {
			ids[item.SourceType] = append(ids[item.SourceType], item.ID)
			seen[item] = true
		}
	}
	for _, list := range ids {
		sort.Strings(list)
	}
	sources, err := json.Marshal(ids)
	if err != nil {
		return nil, err
	}
	var created []string
	err = db.Transaction(func(tx *gorm.DB) error {
		var assets, contracts []brandSource
		if list := ids["asset"]; len(list) > 0 {
			if err := s.assets(tx, u).Select("id,customer_id,customer_name,vendor_brand,sn_code,service_end::text AS service_end").
				Where("id IN ?", list).Find(&assets).Error; err != nil {
				return err
			}
		}
		if list := ids["contract"]; len(list) > 0 {
			if err := s.contracts(tx, u).Select("id,customer_id,customer_name,brand AS vendor_brand").
				Where("id IN ?", list).Find(&contracts).Error; err != nil {
				return err
			}
		}
		if list := ids["productOp"]; len(list) > 0 {
			if !s.deps.Perm.HasAction(tx.Statement.Context, u, matrixFeature, "view") {
				return gorm.ErrRecordNotFound
			}
			var ops []brandSource
			if err := s.scoped(tx, u, "op_customer_operations").Select("id,customer_id,customer_name,vendor_brand").Where("id IN ? AND stage NOT IN ('机会成交','机会关闭')", list).Find(&ops).Error; err != nil {
				return err
			}
			contracts = append(contracts, ops...)
		}
		if len(assets)+len(contracts) != len(seen) {
			return gorm.ErrRecordNotFound
		}
		// Recheck the current scope even on retries. Serialize before the receipt lookup.
		if key != "" {
			if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", "zhonganoa:brand-action:"+u.ID+":"+key).Error; err != nil {
				return err
			}
			var saved struct {
				Matches bool
				Result  string
			}
			result := tx.Raw(`SELECT action_type=? AND sources=?::jsonb AS matches,created_ids::text AS result
                FROM op_brand_action_requests WHERE actor_id=? AND request_key=?`, action, string(sources), u.ID, key).Scan(&saved)
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected != 0 {
				if !saved.Matches {
					return errReplayConflict
				}
				return json.Unmarshal([]byte(saved.Result), &created)
			}
		}
		for _, src := range append(assets, contracts...) {
			brand := NormalizeVendorBrand(src.VendorBrand)
			title := src.CustomerName + " " + brand
			id := uuid.NewString()
			var err error
			switch action {
			case "lead":
				err = tx.Table("sal_leads").Create(map[string]any{"id": id, "lead_no": "LD-" + id, "title": title + " 跟进",
					"source": "原厂经营", "vendor_brand": brand, "customer_id": src.CustomerID, "customer_name": src.CustomerName,
					"status": "跟进中", "owner_id": u.ID, "owner_name": u.Name, "dept_id": u.DeptID}).Error
			case "operate":
				zero := 0.0
				op := newCustomerOp(u, src.CustomerID, src.CustomerName, brand, title+" 存量经营", &zero)
				id = op.ID
				err = tx.Table("op_customer_operations").Create(&op).Error
			case "ticket":
				err = tx.Exec(`INSERT INTO srv_tickets_400
 (id,ticket_no,customer_id,customer_name,vendor_brand,sn_code,service_end,warranty_status,source,title,description)
 VALUES (?,?,?,?,?,?,nullif(?,'')::date,CASE WHEN ?='' THEN '未知' WHEN nullif(?,'')::date<`+today+` THEN '已过保' ELSE '在保' END,
 '人工建单',?,'原厂客户巡检')`, id, "400-"+id, src.CustomerID, src.CustomerName, brand, src.SNCode, src.ServiceEnd, src.ServiceEnd, src.ServiceEnd, title+" 巡检").Error
			default:
				return errInvalidItem
			}
			if err != nil {
				return err
			}
			created = append(created, id)
		}
		if key != "" {
			result, err := json.Marshal(created)
			if err != nil {
				return err
			}
			return tx.Exec(`INSERT INTO op_brand_action_requests(actor_id,request_key,action_type,sources,created_ids)
                VALUES(?,?,?,?::jsonb,?::jsonb)`, u.ID, key, action, string(sources), string(result)).Error
		}
		return nil
	})
	return created, err
}

var errInvalidItem = errors.New("请选择有效的合同、资产或经营机会")

var errReplayConflict = errors.New("本次提交内容已变更，请重新选择")
