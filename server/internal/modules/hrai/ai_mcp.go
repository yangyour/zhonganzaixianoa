package hrai

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

const mcpVersion = "2026-07-28"

var mcpVersions = []string{mcpVersion, "2025-11-25", "2025-06-18", "2025-03-26"}

func (m module) mcp(c *gin.Context) {
	if origin := c.GetHeader("Origin"); origin != "" {
		u, err := url.Parse(origin)
		if err != nil || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || (u.Scheme != "http" && u.Scheme != "https") || !strings.EqualFold(u.Host, c.Request.Host) {
			c.Status(403)
			return
		}
	}
	var req struct {
		JSONRPC, Method string
		ID              json.RawMessage
		Params          struct {
			Name            string
			ProtocolVersion string
			Meta            map[string]any `json:"_meta"`
			Arguments       json.RawMessage
		}
	}
	fail := func(status, code int, message string) {
		e := gin.H{"code": code, "message": message}
		if code == -32022 {
			e["data"] = gin.H{"supported": mcpVersions}
		}
		c.JSON(status, gin.H{"jsonrpc": "2.0", "id": req.ID, "error": e})
	}
	raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 64<<10))
	if err != nil || !json.Valid(raw) {
		fail(400, -32700, "Parse error")
		return
	}
	if json.Unmarshal(raw, &req) != nil || req.JSONRPC != "2.0" || req.Method == "" {
		req.ID = nil
		fail(400, -32600, "Invalid Request")
		return
	}
	version, _ := req.Params.Meta["io.modelcontextprotocol/protocolVersion"].(string)
	header := c.GetHeader("MCP-Protocol-Version")
	modern := header == mcpVersion || version != ""
	if modern && (header != version || c.GetHeader("Mcp-Method") != req.Method || req.Method == "tools/call" && c.GetHeader("Mcp-Name") != req.Params.Name) {
		fail(400, -32020, "HeaderMismatch")
		return
	}
	if header != "" && !slices.Contains(mcpVersions, header) {
		fail(400, -32022, "UnsupportedProtocolVersion")
		return
	}
	if len(req.ID) == 0 {
		if strings.HasPrefix(req.Method, "notifications/") {
			c.Status(202)
			return
		}
		fail(400, -32600, "Invalid Request")
		return
	}
	if req.ID[0] != '"' && req.ID[0] != '-' && (req.ID[0] < '0' || req.ID[0] > '9') {
		req.ID = nil
		fail(400, -32600, "Invalid Request")
		return
	}
	success := func(result gin.H) {
		if modern || req.Method == "server/discover" {
			result["resultType"] = "complete"
			result["_meta"] = gin.H{"io.modelcontextprotocol/serverInfo": gin.H{"name": "zhonganoa", "version": "2.0.0"}}
		}
		c.JSON(200, gin.H{"jsonrpc": "2.0", "id": req.ID, "result": result})
	}
	switch req.Method {
	case "initialize", "server/discover":
		v := req.Params.ProtocolVersion
		if !slices.Contains(mcpVersions, v) {
			v = mcpVersion
		}
		data := gin.H{"capabilities": gin.H{"tools": gin.H{"listChanged": false}}, "serverInfo": gin.H{"name": "zhonganoa", "version": "2.0.0"}}
		if req.Method == "initialize" {
			data["protocolVersion"] = v
		} else {
			delete(data, "serverInfo")
			data["supportedVersions"] = mcpVersions
		}
		success(data)
	case "tools/list":
		list := []gin.H{}
		for _, s := range aiTools {
			if !m.toolAllowed(c, s) && !(s.name == "case_search" && m.toolAllowed(c, toolSpec{feature: "consign.ticket400", action: "consign.ticket400"})) {
				continue
			}
			props := gin.H{"query": gin.H{"type": "string"}}
			if s.name == "model_prices" {
				props["model"] = gin.H{"type": "string"}
			}
			if s.name == "case_search" {
				props["scene"] = gin.H{"type": "string", "enum": []string{"project", "ticket"}}
			}
			list = append(list, gin.H{"name": s.name, "description": s.title, "annotations": gin.H{"readOnlyHint": true}, "inputSchema": gin.H{"type": "object", "properties": props, "additionalProperties": false}})
		}
		success(gin.H{"tools": list})
	case "tools/call":
		var a toolArgs
		if len(req.Params.Arguments) > 0 {
			dec := json.NewDecoder(bytes.NewReader(req.Params.Arguments))
			dec.DisallowUnknownFields()
			if dec.Decode(&a) != nil || a.Scene != "" && (req.Params.Name != "case_search" || a.Scene != "ticket" && a.Scene != "project") || a.Model != "" && req.Params.Name != "model_prices" {
				_, _ = m.auditTool(c, "mcp", "invalid_arguments", 0, time.Now(), true, false)
				fail(400, -32602, "Invalid params")
				return
			}
		}
		out, e := m.runTool(c, "mcp", req.Params.Name, a, false)
		message := errToolDenied.Error()
		if e == nil {
			data, _ := json.Marshal(out)
			message = string(data)
		} else if e != errToolDenied {
			message = "暂时无法读取该项记录。"
		}
		success(gin.H{"content": []gin.H{{"type": "text", "text": message}}, "isError": e != nil})
	default:
		fail(404, -32601, "Method not found")
	}
}
