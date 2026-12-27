package workflow

import (
	"slices"
	"strings"

	"gorm.io/gorm"
)

func templates(db *gorm.DB) ([]Template, error) {
	var list []Template
	err := db.Where("enabled AND NOT hidden").Order("sort_order, code").Find(&list).Error
	return list, err
}

func snapshot(t Template, initiator Person) ([]Node, error) {
	nodes := slices.Clone(t.Nodes)
	if len(nodes) < 4 || nodes[0].Type != "START" || nodes[1].Type != "SUBMIT" || nodes[len(nodes)-1].Type != "END" {
		return nil, errInvalid
	}
	hasApproval := false
	for j := range nodes {
		n := &nodes[j]
		n.Status = ""
		if strings.TrimSpace(n.Label) == "" || !validHours(n.SLAHours) {
			return nil, errInvalid
		}
		if j < 2 || j == len(nodes)-1 {
			if n.Condition != nil {
				return nil, errInvalid
			}
			continue
		}
		switch n.Type {
		case "APPROVE":
			hasApproval = true
		case "CC":
		default:
			return nil, errInvalid
		}
		switch n.AssigneeType {
		case "", "USER", "ROLE", "POST", "DEPT_LEAD", "DIRECT_MANAGER", "INITIATOR_SELECT":
		default:
			return nil, errInvalid
		}
		if n.SignMode != "" && n.SignMode != "AND" && n.SignMode != "OR" {
			return nil, errInvalid
		}
		if _, err := matches(n.Condition, routeInput{}); err != nil {
			return nil, err
		}
	}
	if !hasApproval {
		return nil, errInvalid
	}
	nodes[1].Assignees = []Person{initiator}
	return nodes, nil
}

func markNodes(i *Instance) {
	for j := range i.Nodes {
		status := "pending"
		switch {
		case i.Nodes[j].Status == "skipped":
			continue
		case j < i.CurrentNodeIndex || i.Status == "APPROVED":
			status = "done"
		case j == i.CurrentNodeIndex && i.Status == "RUNNING":
			status = "active"
		case j == i.CurrentNodeIndex && i.Status == "REJECTED":
			status = "rejected"
		case i.Status != "RUNNING":
			status = "cancelled"
		}
		i.Nodes[j].Status = status
	}
}
