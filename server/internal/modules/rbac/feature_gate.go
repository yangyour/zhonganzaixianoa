package rbac

import (
	"context"
	"encoding/json"
	"maps"
	"time"
	"zhonganoa-server/internal/shared"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"zhonganoa-server/internal/response"
)

// 每档只列出新增项，与 src/config/editions.ts 的继承顺序一致。
var presets = func() map[string]map[string]bool {
	tiers := []struct {
		id    string
		added []string
	}{
		{"basic", []string{"synergy.portal", "synergy.dailyReport", "basics.customer", "sales.leads", "sales.projects"}},
		{"elite", []string{"synergy.roleDashboards", "synergy.expense", "sales.priceApproval", "commerce.salesContract", "target.management"}},
		{"pro", []string{"basics.customerOp", "basics.asset", "sales.ironTriangle", "commerce.purchase", "commerce.finance",
			"consign.pmpDelivery", "consign.ticket400", "operation.renewal", "operation.brandMatrix", "analysis.bi", "hr.core"}},
		{"enterprise", []string{"kpi.builder", "hr.talent", "integration.erpFinance", "integration.msp", "integration.wecomTicket"}},
	}
	out := make(map[string]map[string]bool)
	for i, t := range tiers {
		flags := map[string]bool{"commerce.loan": false, "basics.channel": false}
		for j, tier := range tiers {
			for _, key := range tier.added {
				flags[key] = j <= i
			}
		}
		out[t.id] = flags
	}
	return out
}()

func distributorFeature(key string) bool {
	return key == "commerce.loan" || key == "basics.channel"
}

// Never write a request-specific feature mask into the shared edition cache.
func (cfg *EditionConfig) forSession(ctx context.Context) {
	if !shared.Distributor(ctx) || cfg.EditionID != "enterprise" {
		cfg.EnabledFeatures = maps.Clone(cfg.EnabledFeatures)
		if cfg.EnabledFeatures != nil {
			cfg.EnabledFeatures["commerce.loan"] = false
			cfg.EnabledFeatures["basics.channel"] = false
		}
	}
}

const editionCacheTTL = 30 * time.Second

// 与更新互斥，防止旧查询在切换套餐后重新填入缓存。
func (m *Module) activeEdition(ctx context.Context) (EditionConfig, error) {
	m.editionMu.RLock()
	defer m.editionMu.RUnlock()
	var cfg EditionConfig
	if m.deps.Redis != nil {
		raw, err := m.deps.Redis.Get(ctx, m.deps.RedisKey("edition:active")).Bytes()
		if err == nil && json.Unmarshal(raw, &cfg) == nil && presets[cfg.EditionID] != nil && len(cfg.EnabledFeatures) == len(presets["enterprise"]) {
			return cfg, nil
		}
	}
	cfg = EditionConfig{}
	if err := m.deps.DB.WithContext(ctx).First(&cfg, 1).Error; err != nil {
		return cfg, err
	}

	m.cacheEdition(ctx, cfg)
	return cfg, nil
}

func (m *Module) cacheEdition(ctx context.Context, cfg EditionConfig) {
	if m.deps.Redis != nil {
		raw, _ := json.Marshal(cfg)
		m.deps.Redis.Set(ctx, m.deps.RedisKey("edition:active"), raw, editionCacheTTL)
	}
}

// 可选流程用 IsEnabled 判断是否跳过，独立路由用 RequireFeature 拦截。
func (m *Module) IsEnabled(ctx context.Context, key string) bool {
	if _, ok := presets["enterprise"][key]; !ok || (distributorFeature(key) && !shared.Distributor(ctx)) {
		return false
	}
	cfg, err := m.activeEdition(ctx)
	return err == nil && cfg.EnabledFeatures[key] && (!distributorFeature(key) || cfg.EditionID == "enterprise")
}

func (m *Module) RequireFeature(key string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !m.IsEnabled(c.Request.Context(), key) {
			response.Forbidden(c, "此功能未开通")
			c.Abort()
			return
		}
		c.Next()
	}
}

func (m *Module) changeEdition(ctx context.Context, actor *shared.AuthUser, ip, target string, change func(*EditionConfig)) (EditionConfig, error) {
	m.editionMu.Lock()
	defer m.editionMu.Unlock()
	var cfg EditionConfig
	err := m.deps.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&cfg, 1).Error; err != nil {
			return err
		}
		before := cfg
		before.EnabledFeatures = maps.Clone(cfg.EnabledFeatures)

		if cfg.EnabledFeatures == nil {
			cfg.EnabledFeatures = map[string]bool{}
		}
		change(&cfg)
		cfg.UpdatedBy = actor.ID
		if err := tx.Save(&cfg).Error; err != nil {
			return err
		}
		return m.appendAudit(tx, actor, "rbac", "update", target, map[string]any{
			"summary": "更新套餐与功能开关", "beforeData": before, "afterData": cfg,
		}, ip)
	})
	if err == nil {
		m.cacheEdition(ctx, cfg)
		cfg.forSession(ctx)
	}
	return cfg, err
}

// License activation uses the same feature list as the edition editor.
func LicensedFeatures(edition string, line string, allowed map[string]bool) map[string]bool {
	if edition == "distributor" {
		edition = "enterprise"
	}
	features := maps.Clone(presets[edition])
	for k, v := range features {
		if distributorFeature(k) {
			v = line == "dmp" && edition == "enterprise"
		}
		features[k] = v && (allowed == nil || allowed[k])
	}
	return features
}
