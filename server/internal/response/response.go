package response

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

type Meta struct {
	Page     int   `json:"page,omitempty"`
	PageSize int   `json:"pageSize,omitempty"`
	Total    int64 `json:"total,omitempty"`
}

type Envelope struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Data    any    `json:"data"`
	Meta    *Meta  `json:"meta,omitempty"`
}

func OK(c *gin.Context, data any) {
	c.JSON(http.StatusOK, Envelope{Code: 0, Message: "ok", Data: data})
}

func OKPage(c *gin.Context, data any, page, pageSize int, total int64) {
	c.JSON(http.StatusOK, Envelope{
		Code:    0,
		Message: "ok",
		Data:    data,
		Meta:    &Meta{Page: page, PageSize: pageSize, Total: total},
	})
}

func Fail(c *gin.Context, httpStatus, code int, msg string) {
	c.JSON(httpStatus, Envelope{Code: code, Message: msg, Data: nil})
}

func BadRequest(c *gin.Context, msg string)  { Fail(c, http.StatusBadRequest, 40001, msg) }
func Unauthorized(c *gin.Context, msg string) { Fail(c, http.StatusUnauthorized, 40101, msg) }
func Forbidden(c *gin.Context, msg string)    { Fail(c, http.StatusForbidden, 40301, msg) }
func NotFound(c *gin.Context, msg string)     { Fail(c, http.StatusNotFound, 40401, msg) }
func ServerError(c *gin.Context, msg string)  { Fail(c, http.StatusInternalServerError, 50001, msg) }
