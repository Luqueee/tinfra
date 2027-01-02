package main

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestBillingPostgres(t *testing.T) {
	databaseURL := os.Getenv("TINFRA_TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("TINFRA_TEST_DATABASE_URL is not set")
	}
	target, err := url.Parse(databaseURL)
	if err != nil || target.Scheme != "postgres" || target.Hostname() != "127.0.0.1" || target.RawQuery != "" {
		t.Fatal("TINFRA_TEST_DATABASE_URL must be a postgres URL on 127.0.0.1 without query parameters")
	}
	port, err := strconv.Atoi(target.Port())
	if err != nil || port < 1 || port > 65535 {
		t.Fatal("TINFRA_TEST_DATABASE_URL must have a valid port")
	}
	total, err := strconv.Atoi(os.Getenv("TINFRA_TEST_TOTAL_CENTS"))
	if err != nil || total <= 0 || total > 2147483647 {
		t.Fatal("TINFRA_TEST_TOTAL_CENTS must be a positive 32-bit integer")
	}
	db, err := sql.Open("postgres", databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	if err := initializeDatabase(ctx, db); err != nil {
		t.Fatal(err)
	}
	const key = "tinfra-billing-test"
	for range 2 {
		req := httptest.NewRequest(http.MethodPost, "/invoices", strings.NewReader(fmt.Sprintf(`{"totalCents":%d}`, total))).WithContext(ctx)
		req.Header.Set("Idempotency-Key", key)
		recorder := httptest.NewRecorder()
		billing(db).ServeHTTP(recorder, req)
		if recorder.Code != http.StatusCreated {
			t.Fatalf("billing status = %d, body = %s", recorder.Code, recorder.Body.String())
		}
	}
	var count, persistedTotal int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*), COALESCE(MAX(total_cents), 0) FROM invoices WHERE idempotency_key = $1`, key).Scan(&count, &persistedTotal); err != nil {
		t.Fatal(err)
	}
	if count != 1 || persistedTotal != total {
		t.Fatalf("invoices for key: count = %d, total = %d; want 1, %d", count, persistedTotal, total)
	}
}
