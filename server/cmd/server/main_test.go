package main

import (
	"slices"
	"testing"
	"zhonganoa-server/internal/config"
)

func TestListenAddresses(t *testing.T) {
	for _, addr := range []string{"0.0.0.0:18050", ":18050", "[::]:18050"} {
		if got := (&config.Config{ListenAddr: addr}).ListenAddresses(); !slices.Equal(got, []string{"127.0.0.1:18050", "172.17.0.1:18050"}) {
			t.Errorf("unexpected bind addresses %v", got)
		}
	}
	if got := (&config.Config{ListenAddr: "127.0.0.1:9080"}).ListenAddresses(); !slices.Equal(got, []string{"127.0.0.1:9080"}) {
		t.Fatalf("explicit bind changed: %v", got)
	}
}
