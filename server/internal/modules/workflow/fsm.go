package workflow

import (
	"context"
	"github.com/looplab/fsm"
)

var instanceEvents = fsm.Events{
	{Name: "approve", Src: []string{"RUNNING"}, Dst: "APPROVED"},
	{Name: "reject", Src: []string{"RUNNING"}, Dst: "REJECTED"},
	{Name: "withdraw", Src: []string{"RUNNING"}, Dst: "WITHDRAWN"},
	{Name: "cancel", Src: []string{"RUNNING"}, Dst: "CANCELLED"},
}
var taskEvents = fsm.Events{
	{Name: "approve", Src: []string{"PENDING"}, Dst: "APPROVED"},
	{Name: "reject", Src: []string{"PENDING"}, Dst: "REJECTED"},
	{Name: "transfer", Src: []string{"PENDING"}, Dst: "TRANSFERRED"},
	{Name: "cancel", Src: []string{"PENDING"}, Dst: "CANCELLED"},
	{Name: "read", Src: []string{"PENDING"}, Dst: "READ"},
}

func transition(state, event string, events fsm.Events) (string, error) {
	machine := fsm.NewFSM(state, events, nil)
	err := machine.Event(context.Background(), event)
	return machine.Current(), err
}
func TransitionInstance(state, event string) (string, error) {
	return transition(state, event, instanceEvents)
}
func TransitionTask(state, event string) (string, error) {
	return transition(state, event, taskEvents)
}

// 对外的办理结果与数据库收件箱状态分开。催办和加签不结束原任务。
var taskResults = map[string]string{"APPROVED": "同意", "REJECTED": "驳回", "TRANSFERRED": "转办", "READ": "已阅", "CANCELLED": "待处理"}
