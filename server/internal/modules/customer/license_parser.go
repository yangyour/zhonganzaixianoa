package customer

import (
	"regexp"
	"strings"

	"github.com/gin-gonic/gin"
	"golang.org/x/text/width"
	"zhonganoa-server/internal/response"
)

type licenseInfo struct {
	Name       string `json:"name"`
	CreditCode string `json:"creditCode"`
	Address    string `json:"address"`
	Industry   string `json:"industry1"`
	Scale      string `json:"scale"`
	LegalRep   string `json:"legalRep"`
}

var (
	licenseLabels = regexp.MustCompile(`统一社会信用代码|社会信用代码|信用代码|企业名称|单位名称|公司名称|名[ \t]*称|法定代表人|法人代表|负责人|法人|注册地址|经营场所|办公地址|企业地址|住[ \t]*所|地址|所属行业|行业分类|行业|企业规模|人员规模|员工人数|参保人数|规模|经营范围|注册资本|实缴资本|成立日期|成立时间|登记机关|登记状态|营业期限|经营期限|核准日期|企业类型|类型|联系电话|电话|邮箱|网址|组织机构代码|工商注册号`)
	licenseCode   = regexp.MustCompile(`(?i)(?:^|[^a-z0-9])([0-9A-HJ-NPQRTUWXY]{2}[0-9]{6}[0-9A-HJ-NPQRTUWXY]{10})(?:$|[^a-z0-9])`)
	companyName   = regexp.MustCompile(`[一-龥A-Za-z0-9（）()·]{2,80}?(?:股份有限公司|有限责任公司|有限公司|合伙企业|研究院|医院|大学)`)
)

func parseLicenseText(text string) licenseInfo {
	var out licenseInfo
	text = strings.TrimSpace(text)
	matches := licenseLabels.FindAllStringIndex(text, -1)
	rank := 0
	for i, m := range matches {
		end := len(text)
		if i+1 < len(matches) {
			end = matches[i+1][0]
		}
		label := strings.Join(strings.Fields(text[m[0]:m[1]]), "")
		val := strings.Trim(text[m[1]:end], " \r\n\t:：,，;；。|　")
		if k := strings.IndexAny(val, "\n\r\t;；|"); k >= 0 {
			val = strings.TrimSpace(val[:k])
		}
		if val == "" || val == "-" {
			continue
		}
		switch label {
		case "名称", "单位名称", "公司名称", "企业名称":
			if out.Name == "" {
				out.Name = val
			}
		case "法定代表人", "法人代表", "负责人", "法人":
			if out.LegalRep == "" {
				out.LegalRep = val
			}
		case "注册地址", "住所", "办公地址", "地址", "经营场所", "企业地址":
			if out.Address == "" || label == "住所" || label == "注册地址" {
				out.Address = val
			}
		case "行业", "行业分类", "所属行业":
			if out.Industry == "" {
				out.Industry = val
			}
		case "企业规模", "人员规模", "规模", "员工人数", "参保人数":
			priority := 1
			if strings.Contains(label, "规模") {
				priority = 2
			}
			if priority > rank {
				out.Scale, rank = val, priority
			}
		case "信用代码", "统一社会信用代码", "社会信用代码":
			code := strings.Join(strings.Fields(width.Narrow.String(val)), "")
			if hit := licenseCode.FindStringSubmatch(code); hit != nil {
				out.CreditCode = strings.ToUpper(hit[1])
			}
		}
	}
	if out.CreditCode == "" {
		if hit := licenseCode.FindStringSubmatch(width.Narrow.String(text)); hit != nil {
			out.CreditCode = strings.ToUpper(hit[1])
		}
	}
	if out.Name == "" {
		out.Name = companyName.FindString(strings.TrimPrefix(text, "营业执照"))
	}
	if out.Industry == "" {
		for _, rule := range []struct{ industry, keywords string }{
			{"医疗健康", "医疗 医药 医院 生物制药"}, {"金融证券", "银行 证券 基金 保险"}, {"现代物流", "物流 供应链 仓储"}, {"能源电力", "电力 电网 石油"}, {"先进制造", "制造 机械 半导体"}, {"信息服务", "软件 互联网 网络 信息技术 数据科技"},
		} {
			for _, word := range strings.Fields(rule.keywords) {
				if strings.Contains(out.Name, word) {
					out.Industry = rule.industry
					return out
				}
			}
		}
	}
	return out
}
func (h handler) parseLicense(c *gin.Context) {
	var in struct {
		Text string `json:"text"`
	}
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.Text) == "" || len(in.Text) > 131072 {
		fail(c, invalid)
		return
	}
	c.Header("Cache-Control", "no-store")
	response.OK(c, parseLicenseText(in.Text))
}
