package commerce

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

// 催收分配只扩大查看、催办和收款核销的范围，不授予编辑、付款或签章权限。
type ordinaryScope struct{}

func restrictCollectionAccess(c *gin.Context) {
	path := c.FullPath()
	if c.Request.Method == http.MethodGet || strings.HasSuffix(path, "/:id/urge") || strings.HasSuffix(path, "/finance/receipt-verifications") || strings.HasSuffix(path, "/bank-pool/:id/allocate") {
		return
	}
	c.Request = c.Request.WithContext(context.WithValue(c.Request.Context(), ordinaryScope{}, true))
}

func (m module) upgradeRoutes(sales, purchase, finance *gin.RouterGroup) {
	action := m.deps.Perm.RequireAction
	require := m.deps.Features.RequireFeature
	sales.POST("/:id/direct-ship", require("commerce.purchase"), action("commerce.purchase", "stockIn"), action("commerce.purchase", "stockOut"), m.deliver("direct_ship"))
	sales.POST("/:id/license-deliver", action("commerce.salesContract", "edit"), m.deliver("software_license"))
	purchase.POST("/outbound/validate-sns", action("commerce.purchase", "stockOut"), m.validateSNs)
	sales.POST("/:id/split-purchases", require("commerce.purchase"), action("commerce.purchase", "edit"), action("field", "unmaskAmount"), m.splitPurchases)
	sales.POST("/:id/custom-archive", action("commerce.salesContract", "sign"), m.customArchive)
	sales.GET("/:id/custom-archive/download", action("data", "download"), m.archiveDownload)
	sales.GET("/:id/milestones", m.getMilestones)
	sales.PUT("/:id/milestones", action("commerce.salesContract", "edit"), m.putMilestones)
	sales.POST("/:id/milestones/:seq/trigger", action("commerce.salesContract", "edit"), m.triggerMilestone)
	finance.GET("/bank-pool", action("commerce.receivable", "verify"), m.bankList)
	finance.POST("/bank-pool", action("commerce.receipt", "edit"), m.bankImport)
	finance.POST("/bank-pool/:id/allocate", action("commerce.receivable", "verify"), m.bankAllocate)
	finance.POST("/invoices/parse-einvoice", action("commerce.invoice", "issue"), m.parseEinvoice)
	finance.GET("/invoices/ledger", m.ledger)
	finance.GET("/ar-aging", m.aging)
	finance.GET("/ar-aging/:contractId/dunning-pdf", action("data", "download"), m.dunning)
	finance.GET("/vouchers/export-erp", action("data", "export"), action("field", "unmaskAmount"), m.vouchers)

	// 终审与原有 PMP 派单仍在同一事务内。保留先前注册的派单函数。
	dispatch := m.deps.DispatchDelivery
	m.deps.DispatchDelivery = func(tx *gorm.DB, id string) error {
		if dispatch != nil {
			if err := dispatch(tx, id); err != nil {
				return err
			}
		}
		mode, err := saleMode(tx, id)
		if err != nil || mode == "warehouse" {
			return err
		}
		var s contract
		if err := tx.Table("com_sales_contracts").Where("id=?", id).Take(&s).Error; err != nil {
			return err
		}
		s.advanceMode(m.flags(tx.Statement.Context), mode)
		return tx.Table("com_sales_contracts").Where("id=?", id).Updates(map[string]any{"fulfillment_node": s.FulfillmentNode, "progress_pct": s.ProgressPct, "status": s.Status}).Error
	}
}

// 调用方先校验访问权限并持有合同或水单行锁，再检查重放。
func once(tx *gorm.DB, u *shared.AuthUser, id, kind, key string, in any, fn func() (any, error)) (json.RawMessage, error) {
	if strings.TrimSpace(key) == "" || len(key) > 256 {
		return nil, badRequest("请检查提交标识")
	}
	raw, err := json.Marshal(in)
	if err != nil {
		return nil, err
	}
	digest := fmt.Sprintf("%x", sha256.Sum256(raw))
	where := map[string]any{"resource_id": id, "operator_id": u.ID, "kind": kind, "request_key": key}
	var prior struct{ RequestHash, ResultJSON string }
	q := tx.Table("com_fulfillment_requests").Select("request_hash,result_json::text AS result_json").Where(where).Limit(1).Find(&prior)
	if q.Error != nil {
		return nil, q.Error
	}
	if q.RowsAffected > 0 {
		if prior.RequestHash != digest {
			return nil, errReplay
		}
		return json.RawMessage(prior.ResultJSON), nil
	}
	result, err := fn()
	if err != nil {
		return nil, err
	}
	data, err := json.Marshal(result)
	if err != nil {
		return nil, err
	}
	where["request_hash"], where["result_json"] = digest, string(data)
	return data, tx.Table("com_fulfillment_requests").Create(where).Error
}

// 旧列表和履约详情使用固定的 JSON 模型。只在这两个只读路由补齐扩展字段，
// 与原有权限过滤、金额掩码和明细共用同一数据库快照。
type saleResponse struct {
	gin.ResponseWriter
	body bytes.Buffer
}

func (w *saleResponse) Write(b []byte) (int, error) { return w.body.Write(b) }

func (m module) saleView(detail bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !detail && c.Query("tab") == "items" {
			m.sales(c)
			return
		}
		original := c.Writer
		buf := &saleResponse{ResponseWriter: original}
		var envelope map[string]any
		err := m.db(c).Transaction(func(tx *gorm.DB) error {
			deps := *m.deps
			deps.DB = tx
			view := module{&deps}
			c.Writer = buf
			defer func() { c.Writer = original }()
			if detail {
				view.fulfillment(c)
			} else {
				view.sales(c)
			}
			if buf.Status() != 200 {
				return nil
			}
			ok, err := exists(tx, milestoneTable)
			if err != nil || !ok {
				return err
			}
			d := json.NewDecoder(&buf.body)
			d.UseNumber()
			if err = d.Decode(&envelope); err != nil {
				return err
			}
			data := envelope["data"].(map[string]any)
			var contracts []any
			if detail {
				contracts = []any{data["contract"]}
			} else {
				contracts, _ = data["items"].([]any)
			}
			ids := make([]string, 0, len(contracts))
			byID := map[string]map[string]any{}
			for _, v := range contracts {
				row := v.(map[string]any)
				id := row["id"].(string)
				ids = append(ids, id)
				byID[id] = row
			}
			if len(ids) == 0 {
				return nil
			}
			var profiles []struct{ ID, FulfillmentMode, ContractTemplateMode, ClausePreset, CollectionOwnerID, CountersignedPDFKey, DraftFileKey string }
			if err = tx.Table("com_sales_contracts").Select("id,fulfillment_mode,contract_template_mode,clause_preset,collection_owner_id,countersigned_pdf_key,draft_file_key").Where("id IN ?", ids).Find(&profiles).Error; err != nil {
				return err
			}
			for _, p := range profiles {
				row := byID[p.ID]
				row["fulfillmentMode"], row["contractTemplateMode"], row["clausePreset"] = p.FulfillmentMode, p.ContractTemplateMode, p.ClausePreset
				row["collectionOwnerId"], row["countersignedPdfKey"], row["draftFileKey"] = p.CollectionOwnerID, p.CountersignedPDFKey, p.DraftFileKey
				if !detail {
					continue
				}
				data["items"], err = salesItems(tx, p.ID, m.flags(c.Request.Context()).purchase && !m.purchaseDenied(c) && m.unmasked(c))
				if err != nil {
					return err
				}
				for key, field := range map[string]string{"availableTabs": "id", "checklist": "key"} {
					list, _ := data[key].([]any)
					filtered := list[:0]
					for _, entry := range list {
						k := entry.(map[string]any)[field]
						if (p.FulfillmentMode == "pure_service" || p.FulfillmentMode == "software_license") && (k == "purchase" || k == "inbound" || k == "outbound") {
							continue
						}
						filtered = append(filtered, entry)
					}
					data[key] = filtered
				}
			}
			return nil
		}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
		if err != nil {
			reply(c, nil, err)
			return
		}
		if envelope == nil {
			c.Data(buf.Status(), "application/json; charset=utf-8", buf.body.Bytes())
			return
		}
		c.JSON(200, envelope)
	}
}
