package sales

import (
	"encoding/json"
	"fmt"
	"math/big"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type rfpRisk struct {
	ClauseNo      string `json:"clauseNo"`
	Requirement   string `json:"requirement"`
	Severity      string `json:"severity"`
	Status        string `json:"status"`
	Advice        string `json:"advice"`
	NeedAuthBrand string `json:"needAuthBrand,omitempty"`
	NeedAuthType  string `json:"needAuthType,omitempty"`
}
type certStaff struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	VendorBrand string `json:"-"`
	CertName    string `json:"certName"`
	ExpireDate  string `json:"expireDate"`
}
type certMatch struct {
	CertKeyword  string      `json:"certKeyword"`
	InStockCount int         `json:"inStockCount"`
	MatchedStaff []certStaff `json:"matchedStaff"`
}
type deviationRow struct {
	Seq        int    `json:"seq"`
	Section    string `json:"section"`
	TenderSpec string `json:"tenderSpec"`
	OurModel   string `json:"ourModel"`
	OurSpec    string `json:"ourSpec"`
	Deviation  string `json:"deviation"`
	Remark     string `json:"remark"`
}

var certWords = regexp.MustCompile(`(?i)\b(?:CISP(?:-PTE|-PTS|-IRE|-IRS|-DSG)?|CISSP|PMP|HCIE|HCIP|HCIA|CCIE|CCNP|CCNA|ITSS|ITIL|CISA|CISM|CEH|OSCP|CISAW|CISP-A|CSIP|CMMI|CCSK|CCSP|H3CIE|H3CSE|RHCE|RHCA|OCP|OCA|CKA|CDSP|ISO27001|ISO9001)\b|深信服|等保|涉密|软考|信息系统项目管理师|系统集成项目管理工程师`)
var criticalWords = regexp.MustCompile(`[★☆*＊▲]|废标|无效标|无效投标|投标无效|否决投标|实质性|投标人资格|资格条件|授权函|承诺函|参数确认函|保证金|社保|社会保险`)
var sectionNo = regexp.MustCompile(`^(?:第[一二三四五六七八九十百0-9]+[章节条款]\s*)?[★▲＊*]?\s*[0-9]+(?:\.[0-9]+)*`)
var technicalWords = regexp.MustCompile(`(?i)吞吐|并发|带宽|端口|接口|硬盘|内存|处理器|防火墙|交换机|网关|服务器|路由器|入侵防御|安全感知|零信任|规则库|技术|性能|规格|型号|参数|支持|功能|配置|[≥≤<>]|[0-9]\s*(?:[KMG]bps|GB|TB|核)`)
var brands = strings.Fields("深信服 华为 华三 H3C 思科 IP-guard 阿里云 腾讯云 长亭 天融信 安恒 文亭 奇安信 绿盟 启明星辰 锐捷 新华三 山石网科 迪普 信锐 浪潮 海康威视 大华 联想 戴尔")

func certKeys(text string) []string {
	var keys []string
	for _, k := range certWords.FindAllString(strings.ToUpper(text), -1) {
		if k == "深信服" && !strings.Contains(text, "认证") && !strings.Contains(text, "证书") && !strings.Contains(text, "持有") {
			continue
		}
		if !slices.Contains(keys, k) {
			keys = append(keys, k)
		}
	}
	return keys
}

func (s service) matchCertificates(db *gorm.DB, tenant string, keys []string) ([]certMatch, error) {
	matches := []certMatch{}
	if len(keys) == 0 || !s.deps.Features.IsEnabled(db.Statement.Context, "hr.core") {
		return matches, nil
	}
	var staff []certStaff
	err := db.Raw(`SELECT a.id,a.name,c.vendor_brand,c.name AS cert_name,coalesce(c.expire_date::text,'') AS expire_date
 FROM hr_employee_certificates c JOIN hr_employee_archives a ON a.id=c.employee_id
 WHERE a.status='active' AND COALESCE(to_jsonb(a)->>'tenant_id','default')=?
 AND (a.offboard_date IS NULL OR a.offboard_date>CURRENT_DATE)
 AND (c.issue_date IS NULL OR c.issue_date<=CURRENT_DATE)
 AND (c.expire_date IS NULL OR c.expire_date>=CURRENT_DATE)
 ORDER BY a.id,c.expire_date DESC NULLS FIRST,c.id`, tenant).Scan(&staff).Error
	if err != nil {
		return nil, err
	}
	for _, key := range keys {
		m := certMatch{CertKeyword: key, MatchedStaff: []certStaff{}}
		for _, person := range staff {
			if len(m.MatchedStaff) > 0 && m.MatchedStaff[len(m.MatchedStaff)-1].ID == person.ID {
				continue
			}
			if (key == "深信服" && strings.Contains(person.VendorBrand, key)) || strings.Contains(strings.ToUpper(person.CertName), key) {
				m.MatchedStaff = append(m.MatchedStaff, person)
			}
		}
		m.InStockCount = len(m.MatchedStaff)
		matches = append(matches, m)
	}
	return matches, nil
}

func assessCert(risk *rfpRisk, keys []string, counts map[string]int) {
	var gaps []string
	for _, key := range keys {
		if n, ok := counts[key]; ok && n == 0 {
			gaps = append(gaps, key)
		}
	}
	switch {
	case len(gaps) > 0:
		risk.Status, risk.Advice = "gap", "未找到在职有效持证人，请核实 "+strings.Join(gaps, "、")+" 资质。"
	case strings.Contains(risk.Requirement, "社保") || strings.Contains(risk.Requirement, "社会保险"):
		risk.Advice = "请核对参保单位、缴费月份和拟派人员名单。"
	case len(keys) > 0 && len(counts) > 0:
		risk.Status, risk.Advice = "matched", "已找到有效持证人，请核对人数和同一人持证要求。"
	}
}

type rfpProduct struct{ VendorBrand, Name, Model, Spec string }

func containsFold(text, term string) bool {
	return term != "" && strings.Contains(strings.ToUpper(text), strings.ToUpper(term))
}

func recommend(line string, catalog []rfpProduct) (rfpProduct, int) {
	line = strings.ToUpper(line)
	var best rfpProduct
	score := 0
	for _, p := range catalog {
		n := 0
		if p.VendorBrand != "" && strings.Contains(line, strings.ToUpper(p.VendorBrand)) {
			n += 2
		}
		if p.Model != "" && strings.Contains(line, strings.ToUpper(p.Model)) {
			n += 8
		}
		if p.Name != "" && strings.Contains(line, strings.ToUpper(p.Name)) {
			n += 3
		}
		if p.Spec != "" && strings.Contains(line, strings.ToUpper(p.Spec)) {
			n += 5
		}
		if n > score {
			best, score = p, n
		}
	}
	return best, score
}

func identifyBrand(text string, products []rfpProduct, r *rfpReview) {
	scores := map[string]int{}
	upper := strings.ToUpper(text)
	for _, brand := range brands {
		scores[brand] = strings.Count(upper, strings.ToUpper(brand))
	}
	for _, p := range products {
		brand := p.VendorBrand
		if _, ok := scores[brand]; !ok {
			scores[brand] = strings.Count(upper, strings.ToUpper(brand))
		}
		if len(p.Model) >= 3 && strings.Contains(upper, strings.ToUpper(p.Model)) {
			scores[brand] += 3
		}
		if len(p.Spec) >= 6 && strings.Contains(upper, strings.ToUpper(p.Spec)) {
			scores[brand] += 2
		}
	}
	peak, total := 0, 0
	for brand, n := range scores {
		total += n
		if n > peak || n == peak && brand < r.TendencyBrand {
			peak, r.TendencyBrand = n, brand
		}
	}
	r.TendencyReason = "未找到明确的品牌或型号特征"
	if peak > 0 {
		r.TendencyConfidence = min(95, 40+peak*10) * peak / total
		r.TendencyReason = fmt.Sprintf("按品牌、型号和规格比对，%s 得分 %d，合计 %d。", r.TendencyBrand, peak, total)
	}
}

// 仅比较有明确上下限、同指标同单位的单项要求，复合条件留给售前确认。
var specMetric = regexp.MustCompile(`(?i)(网络层吞吐量|应用层吞吐量|吞吐量|并发连接数|带宽|内存|端口数)\s*(≥|>=|不低于|至少|≤|<=|不超过|至多|为|:|：)?\s*([0-9]+(?:\.[0-9]+)?)\s*(Gbps|Mbps|TB|GB|万|个|条)`)

func compareSpec(row *deviationRow) {
	req := specMetric.FindAllStringSubmatch(row.TenderSpec, -1)
	if len(req) != 1 || req[0][2] == "" || strings.ContainsAny(row.TenderSpec, "，,、；;且") {
		return
	}
	q := req[0]
	if tail := strings.TrimSpace(strings.SplitN(row.TenderSpec, q[0], 2)[1]); tail != "" {
		return
	}
	for _, v := range specMetric.FindAllStringSubmatch(row.OurSpec, -1) {
		if len(q[3]) > 24 || len(v[3]) > 24 {
			return
		}
		if q[1] != v[1] || !strings.EqualFold(q[4], v[4]) || !slices.Contains([]string{"", "为", ":", "："}, v[2]) {
			continue
		}
		want, ok := new(big.Rat).SetString(q[3])
		if !ok {
			return
		}
		got, ok := new(big.Rat).SetString(v[3])
		if !ok {
			return
		}
		cmp := got.Cmp(want)
		switch q[2] {
		case "≤", "<=", "不超过", "至多":
			cmp = -cmp
		case "≥", ">=", "不低于", "至少":
		default:
			return
		}
		row.Remark = fmt.Sprintf("%s为%s%s，", q[1], v[3], v[4])
		switch cmp {
		case 1:
			row.Deviation = "正偏离"
			row.Remark += "优于要求。"
		case 0:
			row.Deviation = "无偏离"
			row.Remark += "符合要求。"
		case -1:
			row.Deviation = "负偏离"
			row.Remark += "未达要求，请确认替代型号。"
		}
		return
	}
}

func (s service) analyzeRequirements(db *gorm.DB, p project, text string, r *rfpReview) error {
	var catalog []rfpProduct
	if err := db.Table("bas_products AS b").Select("vendor_brand,name,model,spec").
		Where("status='在售' AND vendor_brand<>'' AND COALESCE(to_jsonb(b)->>'tenant_id','default')=?", r.TenantID).
		Order("id").Find(&catalog).Error; err != nil {
		return err
	}
	identifyBrand(text, catalog, r)
	lines := strings.FieldsFunc(text, func(ch rune) bool { return strings.ContainsRune("\n\r。；;", ch) })
	if len(lines) > 4000 {
		return invalid("条款过多，请分章提交")
	}
	var keys []string
	for i, v := range lines {
		line := strings.TrimSpace(v)
		if line == "" {
			continue
		}
		section := first(sectionNo.FindString(line), fmt.Sprintf("第 %d 段", i+1))
		required := certKeys(line)
		for _, k := range required {
			if !slices.Contains(keys, k) {
				keys = append(keys, k)
			}
		}
		critical := criticalWords.MatchString(line) || len(required) > 0
		if critical {
			risk := rfpRisk{ClauseNo: section, Requirement: line, Severity: "critical", Status: "pending", Advice: "请逐项准备证明材料并核对原文。"}
			if isLetter(line) {
				risk.NeedAuthType = "唯一授权函"
				for _, kind := range []string{"原厂服务承诺函", "原厂参数确认函"} {
					if strings.Contains(line, kind) {
						risk.NeedAuthType = kind
					}
				}
				var requiredBrands []string
				for _, brand := range brands {
					if containsFold(line, brand) && !(brand == "华三" && strings.Contains(line, "新华三")) {
						requiredBrands = append(requiredBrands, brand)
					}
				}
				if len(requiredBrands) == 0 && r.TendencyBrand != "" {
					requiredBrands = append(requiredBrands, r.TendencyBrand)
				}
				if len(requiredBrands) == 0 {
					requiredBrands = append(requiredBrands, p.VendorBrands...)
				}
				if len(requiredBrands) > 0 {
					for _, brand := range requiredBrands[1:] {
						extra := risk
						extra.NeedAuthBrand = brand
						r.DisqualifyRisks = append(r.DisqualifyRisks, extra)
					}
					risk.NeedAuthBrand = requiredBrands[0]
				}
			}
			r.DisqualifyRisks = append(r.DisqualifyRisks, risk)
		}
		product, n := recommend(line, catalog)
		if n < 3 && !technicalWords.MatchString(line) && (critical || len(lines) > 1 && !strings.ContainsAny(line, "须应需")) {
			continue
		}
		row := deviationRow{Seq: len(r.DeviationRows) + 1, Section: section, TenderSpec: line, Deviation: "负偏离", Remark: "缺少匹配规格，请核实后填写。"}
		if n >= 3 {
			row.OurModel, row.OurSpec = product.Model, product.Spec
			row.Remark = "候选型号，需核对全部参数。"
			compareSpec(&row)
			if product.Spec != "" && containsFold(product.Spec, strings.TrimSpace(strings.TrimPrefix(line, section))) {
				row.Deviation, row.Remark = "无偏离", "产品规格包含该项要求。"
			}
		}
		r.DeviationRows = append(r.DeviationRows, row)
	}
	var err error
	r.CertMatches, err = s.matchCertificates(db, r.TenantID, keys)
	if err != nil {
		return err
	}
	counts := map[string]int{}
	for _, m := range r.CertMatches {
		counts[m.CertKeyword] = m.InStockCount
	}
	letters, err := loadLetters(db, p.ID, false)
	if err != nil {
		return err
	}
	for i := range r.DisqualifyRisks {
		risk := &r.DisqualifyRisks[i]
		assessCert(risk, certKeys(risk.Requirement), counts)
		if risk.NeedAuthType != "" {
			checkLetter(risk, letters)
		}
	}
	return nil
}

func isLetter(line string) bool {
	return strings.Contains(line, "授权函") || strings.Contains(line, "原厂服务承诺函") || strings.Contains(line, "原厂参数确认函")
}

type authLetter struct{ Brand, AuthType, Status, ValidUntil string }

func loadLetters(db *gorm.DB, id string, lock bool) ([]authLetter, error) {
	var row biddingInfo
	q := db.Table("sal_project_biddings").Select("auth_letters_json").Where("project_id=?", id)
	if lock {
		q = q.Clauses(clause.Locking{Strength: "UPDATE"})
	}
	if err := q.Find(&row).Error; err != nil {
		return nil, err
	}
	var letters []authLetter
	if len(row.AuthLetters) > 0 {
		if err := json.Unmarshal(row.AuthLetters, &letters); err != nil {
			return nil, err
		}
	}
	return letters, nil
}

func checkLetter(risk *rfpRisk, letters []authLetter) bool {
	brand, kind := risk.NeedAuthBrand, risk.NeedAuthType
	status := ""
	for _, l := range letters {
		if !strings.EqualFold(l.Brand, brand) || first(l.AuthType, "唯一授权函") != kind {
			continue
		}
		status = first(l.Status, "未申请")
		if status == "已签发" {
			if l.ValidUntil == "" || l.ValidUntil >= time.Now().In(businessZone).Format(time.DateOnly) {
				break
			}
			status = "已过期"
		}
	}
	if risk.Status != "gap" {
		risk.Status = "pending"
		if status == "已签发" && !strings.Contains(risk.Requirement, "社保") && !strings.Contains(risk.Requirement, "社会保险") {
			risk.Status = "matched"
		}
		risk.Advice = first(brand, "待确认原厂") + kind + first(status, "尚未登记") + "。"
	}
	return status != ""
}

func syncLetters(tx *gorm.DB, p project, r *rfpReview) error {
	if !slices.ContainsFunc(r.DisqualifyRisks, func(item rfpRisk) bool { return isLetter(item.Requirement) || item.NeedAuthBrand != "" }) {
		return nil
	}
	if err := tx.Exec("INSERT INTO sal_project_biddings(project_id) VALUES(?) ON CONFLICT DO NOTHING", p.ID).Error; err != nil {
		return err
	}
	letters, err := loadLetters(tx, p.ID, true)
	if err != nil {
		return err
	}
	var additions []map[string]string
	for i := range r.DisqualifyRisks {
		risk := &r.DisqualifyRisks[i]
		if !isLetter(risk.Requirement) && risk.NeedAuthBrand == "" {
			continue
		}
		risk.NeedAuthBrand = first(risk.NeedAuthBrand, r.TendencyBrand, first(p.VendorBrands...))
		risk.NeedAuthType = first(risk.NeedAuthType, "唯一授权函")
		if risk.NeedAuthBrand == "" {
			return invalid("请先确认授权函品牌")
		}
		if !slices.Contains([]string{"唯一授权函", "原厂服务承诺函", "原厂参数确认函"}, risk.NeedAuthType) {
			return invalid("请检查授权函类型")
		}
		if checkLetter(risk, letters) {
			continue
		}
		additions = append(additions, map[string]string{"id": uuid.NewString(), "brand": risk.NeedAuthBrand, "authType": risk.NeedAuthType, "status": "未申请"})
		letters = append(letters, authLetter{risk.NeedAuthBrand, risk.NeedAuthType, "未申请", ""})
		checkLetter(risk, letters)
	}
	if len(additions) == 0 {
		return nil
	}
	data, err := json.Marshal(additions)
	if err != nil {
		return err
	}
	return tx.Exec("UPDATE sal_project_biddings SET auth_letters_json=auth_letters_json || ?::jsonb, updated_at=now() WHERE project_id=?", string(data), p.ID).Error
}
