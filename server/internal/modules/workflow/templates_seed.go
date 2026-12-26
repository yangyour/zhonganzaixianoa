package workflow

import (
	"errors"
	"gorm.io/gorm"
)

// 004 迁移是模板和演示单据的唯一来源，实例保留发起时的节点快照。
func templates(db *gorm.DB) ([]Template, error) {
	var list []Template
	err := db.Order("sort_order, code").Find(&list).Error
	return list, err
}

func snapshot(t Template, initiator Person) ([]Node, error) {
	nodes := t.Nodes
	if len(nodes) < 4 || nodes[0].Type != "START" || nodes[1].Type != "SUBMIT" || nodes[2].Type != "APPROVE" || nodes[len(nodes)-1].Type != "END" {
		return nil, errors.New("invalid workflow topology")
	}
	for _, n := range nodes[2 : len(nodes)-1] {
		if (n.Type != "APPROVE" && n.Type != "CC") || len(n.Assignees) == 0 {
			return nil, errors.New("missing workflow participants")
		}
	}
	nodes[1].Assignees = []Person{initiator}
	return nodes, nil
}

func markNodes(i *Instance) {
	for j := range i.Nodes {
		status := "pending"
		switch {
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
