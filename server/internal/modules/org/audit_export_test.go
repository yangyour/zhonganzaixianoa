package org

import "testing"

func TestAuditCSVCell(t *testing.T) {
	for _, s := range []string{"=1+1", " +1", "\t-2", "\r\n@x", "\ufeff\u200b=1", "\u3000＋1", "\u0000＠函数"} {
		if auditCSVCell(s) != "'"+s {
			t.Fatal("unsafe formula prefix")
		}
	}
	for _, s := range []string{"", "普通,动作", "a+b", "审批通过", "更新\"角色\""} {
		if auditCSVCell(s) != s {
			t.Fatal("unexpected change")
		}
	}
}

func TestAuditCSVPrivacy(t *testing.T) {
	if auditIdentifier("王海洋") != "王***" || auditIdentifier("13800009999") != "13***99" || auditIdentifier("李") != "*" {
		t.Fatal("unsafe identity")
	}
	if auditNetwork("::ffff:192.0.2.10") != "192.0.2.0/24" || auditNetwork("2001:db8:abcd::1") != "2001:db8:abcd::/48" || auditNetwork("bad") != "" {
		t.Fatal("unsafe IP")
	}
}
