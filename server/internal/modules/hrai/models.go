package hrai

import (
	"errors"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type module struct{ *shared.Deps }

func (m module) db(c *gin.Context) *gorm.DB {
	if m.DB == nil {
		return nil
	}
	// Sensitive fields must not appear in interpolated SQL traces, even in development.
	return m.DB.WithContext(c.Request.Context()).Session(&gorm.Session{Logger: logger.Discard})
}

var errInvalid = errors.New("invalid request")
var errConflict = errors.New("invalid state")

func result(c *gin.Context, data any, err error) {
	var pg *pgconn.PgError
	switch {
	case err == nil:
		response.OK(c, data)
	case errors.Is(err, org.ErrSeats):
		response.Forbidden(c, err.Error())
	case errors.Is(err, gorm.ErrRecordNotFound):
		response.NotFound(c, "记录不存在")
	case errors.Is(err, errConflict):
		response.Fail(c, 409, 40901, "记录状态已变更，请刷新")
	case errors.Is(err, errInvalid), errors.As(err, &pg) && (strings.HasPrefix(pg.Code, "23") || strings.HasPrefix(pg.Code, "22")):
		response.BadRequest(c, "请检查填写内容或重复记录")
	default:
		response.ServerError(c, "操作失败，请稍后重试")
	}
}

func changed(r *gorm.DB) error {
	if r.Error != nil {
		return r.Error
	}
	if r.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return nil
}

func hasRole(u *shared.AuthUser, roles ...string) bool {
	if u == nil {
		return false
	}
	for _, want := range roles {
		if strings.EqualFold(u.Role, want) {
			return true
		}
		for _, id := range u.RoleIDs {
			if strings.TrimPrefix(strings.ToLower(id), "role:") == want {
				return true
			}
		}
	}
	return false
}
func isHR(u *shared.AuthUser) bool {
	return u != nil && (u.IsAdmin || hasRole(u, "hr", "hrd", "admin", "人事专员", "人力资源总监"))
}

type candidate struct{ Name, DeptID, Track, Title, Status string }
type offer struct {
	Username   string   `json:"username" binding:"omitempty,min=2,max=64"`
	Password   string   `json:"password" binding:"omitempty,min=8,max=72"`
	BaseSalary *float64 `json:"baseSalary" binding:"omitempty,gte=0"`
	Employee   *struct {
		Username   string   `json:"username" binding:"required,min=2,max=64"`
		BaseSalary *float64 `json:"baseMonthlySalary" binding:"required,gte=0"`
	} `json:"employee"`
}
type successor struct{ ID, Name, DeptID, DeptName string }
type certificate struct {
	EmployeeID  string    `json:"employeeId"`
	Name        string    `json:"name"`
	VendorBrand string    `json:"vendorBrand"`
	ExpireDate  time.Time `json:"expireDate"`
	DaysLeft    int       `json:"daysLeft"`
	Warning     bool      `json:"warning"`
	Critical    bool      `json:"critical"`
}
type talentGridRow struct {
	Dimensions     string  `json:"-"`
	Bonus          float64 `json:"-"`
	EmployeeID     string  `json:"employeeId"`
	Name           string  `json:"name"`
	Grade          string  `json:"grade"`
	CompositeScore float64 `json:"compositeScore"`
	CellID         string  `json:"cellId"`
}

type recommendation struct {
	Title        string   `json:"title"`
	DeptName     string   `json:"-"`
	Grade        string   `json:"-"`
	Clients      int      `json:"-"`
	EmployeeID   string   `json:"employeeId"`
	Name         string   `json:"name"`
	Track        string   `json:"track"`
	Score        float64  `json:"score"`
	Reasons      []string `json:"reasons" gorm:"-"`
	Certificates int      `json:"-"`
	Projects     int      `json:"-"`
	Deliveries   int      `json:"-"`
	SameDept     bool     `json:"-"`
}
