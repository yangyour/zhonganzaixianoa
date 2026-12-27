package operation

import (
	"strings"
	"time"
	"zhonganoa-server/internal/shared"
)

type service struct{ deps *shared.Deps }

var brandNames = map[string]string{
	"sangfor": "深信服", "深信服科技": "深信服",
	"huawei": "华为", "华为技术": "华为",
	"tencentcloud": "腾讯云", "腾讯": "腾讯云", "tencent cloud": "腾讯云",
	"aliyun": "阿里云", "阿里": "阿里云", "alibaba cloud": "阿里云",
	"topsec": "天融信",
	"anheng": "安恒", "dbappsecurity": "安恒", "安恒信息": "安恒",
	"chaitin": "长亭", "雷池": "长亭", "长亭科技": "长亭",
	"qingteng": "青藤云", "青藤": "青藤云",
	"ipguard": "IP-guard", "ipg": "IP-guard", "溢信": "IP-guard", "ip guard": "IP-guard", "ip-guard": "IP-guard",
	"h3c": "华三", "新华三": "华三",
	"cisco":     "思科",
	"hillstone": "山石网科", "山石": "山石网科",
	"kstar":    "科士达",
	"secsmart": "闪捷",
	"ankki":    "昂楷",
	"jit":      "吉大正元",
	"paraview": "派拉",
	"dji":      "大疆",
	"hanteyun": "瀚特云",
	"wenting":  "文亭",
}

func NormalizeVendorBrand(raw string) string {
	raw = strings.TrimSpace(raw)
	if name, ok := brandNames[strings.ToLower(raw)]; ok {
		return name
	}
	return raw
}

func expiryBucket(days int) string {
	switch {
	case days < 0:
		return "expired"
	case days <= 30:
		return "30d"
	case days <= 60:
		return "60d"
	case days <= 90:
		return "90d"
	default:
		return "later"
	}
}

type renewal struct {
	UpdatedAt       time.Time `json:"-"`
	PoolAmount      *float64  `json:"-"`
	Progress        int       `json:"progress"`
	RenewalChecks   []bool    `json:"renewalChecks" gorm:"serializer:json"`
	Extra           string    `json:"extra"`
	ID              string    `json:"id"`
	RenewalNo       string    `json:"renewalNo"`
	AssetID         string    `json:"assetId"`
	TargetYear      int       `json:"targetYear"`
	CustomerID      string    `json:"customerId"`
	CustomerName    string    `json:"customerName"`
	OrigContractNo  string    `json:"origContractNo"`
	VendorBrand     string    `json:"vendorBrand"`
	SNCode          string    `gorm:"column:sn_code" json:"snCode"`
	ServiceEnd      string    `json:"serviceEnd"`
	WinStatus       string    `json:"winStatus"`
	Stage           string    `json:"stage"`
	EstimatedAmount *float64  `json:"estimatedAmount"`
	OwnerID         string    `json:"ownerId"`
	OwnerName       string    `json:"ownerName"`
	DeptID          string    `json:"deptId"`
	DaysToExpiry    int       `json:"daysToExpiry"`
	ExpiryBucket    string    `gorm:"-" json:"expiryBucket"`
}

type customerOp struct {
	Note            string    `json:"note"`
	Progress        *int      `json:"progress,omitempty"`
	ID              string    `json:"id"`
	OperationNo     string    `json:"operationNo"`
	Title           string    `json:"title"`
	CustomerID      string    `json:"customerId"`
	CustomerName    string    `json:"customerName"`
	VendorBrand     string    `json:"vendorBrand"`
	Stage           string    `json:"stage"`
	EstimatedAmount *float64  `json:"estimatedAmount"`
	OwnerID         string    `json:"ownerId"`
	OwnerName       string    `json:"ownerName"`
	DeptID          string    `json:"deptId"`
	CreatedAt       time.Time `json:"createdAt"`
	UpdatedAt       time.Time `json:"updatedAt"`
}

type vendor struct {
	IsStrategic        bool            `json:"isStrategic"`
	CustomerNames      string          `json:"-"`
	Customers          map[string]bool `json:"-" gorm:"-"`
	VendorCode         string          `json:"vendorCode"`
	Brand              string          `json:"brand"`
	SortOrder          int             `json:"sortOrder"`
	TierTargetAmount   *float64        `json:"tierTargetAmount"`
	RequiredCertsCount int             `json:"requiredCertsCount"`
	ContractAmount     *float64        `json:"contractAmount"`
	PipelineAmount     *float64        `json:"pipelineAmount"`
	ContractAmountWan  *float64        `json:"contractAmountWan"`
	PipelineAmountWan  *float64        `json:"pipelineAmountWan"`
	ContractCount      int             `json:"contractCount"`
	PipelineCount      int             `json:"pipelineCount"`
	CustomerCount      int             `json:"customerCount"`
	AssetCount         int             `json:"assetCount"`
	ExpiringAssetCount int             `json:"expiringAssetCount"`
	Details            string          `json:"-"`
}

type brandDetail struct {
	ID           string   `json:"id"`
	Code         string   `json:"code"`
	Brand        string   `json:"brand"`
	SourceType   string   `json:"sourceType"`
	SourceLabel  string   `json:"sourceLabel"`
	CustomerID   string   `json:"customerId"`
	Customer     string   `json:"customer"`
	Title        string   `json:"title"`
	Owner        string   `json:"owner"`
	Amount       *float64 `json:"amount"`
	Qty          int      `json:"qty,omitempty"`
	Spec         string   `json:"spec,omitempty"`
	SNCode       string   `json:"snCode,omitempty"`
	ContractCode string   `json:"contractCode"`
	Date         string   `json:"date"`
	Status       string   `json:"status"`
}

type brandItem struct {
	ID         string `json:"id"`
	SourceType string `json:"sourceType"`
}

type brandSource struct {
	ID, CustomerID, CustomerName, VendorBrand, SNCode, ServiceEnd string
}

func validTransition(from, to string) bool {
	switch from {
	case "机会分析":
		return to == "机会验证" || to == "机会关闭"
	case "机会验证":
		return to == "机会跟进" || to == "机会关闭"
	case "机会跟进":
		return to == "机会成交" || to == "机会关闭"
	}
	return false
}
