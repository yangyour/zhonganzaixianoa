package main

import (
	"slices"
	"testing"
)

func TestListenAddresses(t *testing.T) {
	for _, addr := range []string{"0.0.0.0:18050", ":18050", "[::]:18050"} {
		if got := listenAddresses(addr); !slices.Equal(got, []string{"127.0.0.1:18050", "172.17.0.1:18050"}) {
			t.Errorf("unexpected bind addresses %v", got)
		}
	}
	if got := listenAddresses("127.0.0.1:9080"); !slices.Equal(got, []string{"127.0.0.1:9080"}) {
		t.Fatalf("explicit bind changed: %v", got)
	}
}
