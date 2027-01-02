package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"time"

	_ "github.com/lib/pq"
)

type request struct {
	TotalCents int `json:"totalCents"`
}

type invoice struct {
	InvoiceID int `json:"invoiceId"`
}

func respond(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func fail(w http.ResponseWriter, status int, message string) {
	respond(w, status, map[string]string{"error": message})
}

func parse(w http.ResponseWriter, r *http.Request) (string, request, bool) {
	key := r.Header.Get("Idempotency-Key")
	var input request
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	if key == "" || decoder.Decode(&input) != nil || input.TotalCents <= 0 || input.TotalCents > 2147483647 {
		fail(w, http.StatusBadRequest, "invalid idempotency key or total")
		return "", input, false
	}
	var extra any
	if decoder.Decode(&extra) != io.EOF {
		fail(w, http.StatusBadRequest, "invalid JSON")
		return "", input, false
	}
	return key, input, true
}

func billing(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		key, input, ok := parse(w, r)
		if !ok {
			return
		}
		var id int
		err := db.QueryRowContext(r.Context(), `INSERT INTO invoices (idempotency_key, total_cents)
			VALUES ($1, $2) ON CONFLICT (idempotency_key) DO UPDATE
			SET idempotency_key = EXCLUDED.idempotency_key
			WHERE invoices.total_cents = EXCLUDED.total_cents RETURNING id`, key, input.TotalCents).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			fail(w, http.StatusConflict, "idempotency key reused with different total")
			return
		}
		if err != nil {
			log.Printf("insert invoice: %v", err)
			fail(w, http.StatusInternalServerError, "database error")
			return
		}
		respond(w, http.StatusCreated, invoice{InvoiceID: id})
	}
}

func checkout(db *sql.DB, billingURL string) http.HandlerFunc {
	// A fresh connection prevents net/http from silently retrying the lost reply.
	client := &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{DisableKeepAlives: true}}
	return func(w http.ResponseWriter, r *http.Request) {
		key, input, ok := parse(w, r)
		if !ok {
			return
		}
		body, _ := json.Marshal(input)
		upstream, err := http.NewRequestWithContext(r.Context(), http.MethodPost, billingURL+"/invoices", bytes.NewReader(body))
		if err != nil {
			fail(w, http.StatusBadGateway, "billing unavailable")
			return
		}
		upstream.Header.Set("Content-Type", "application/json")
		upstream.Header.Set("Idempotency-Key", key)
		response, err := client.Do(upstream)
		if err != nil {
			fail(w, http.StatusBadGateway, "billing unavailable")
			return
		}
		defer response.Body.Close()
		if response.StatusCode == http.StatusConflict {
			fail(w, http.StatusConflict, "idempotency key reused with different total")
			return
		}
		var result invoice
		if response.StatusCode != http.StatusCreated || json.NewDecoder(io.LimitReader(response.Body, 4096)).Decode(&result) != nil || result.InvoiceID <= 0 {
			fail(w, http.StatusBadGateway, "billing unavailable")
			return
		}
		var orderID int
		err = db.QueryRowContext(r.Context(), `INSERT INTO orders (idempotency_key, total_cents, invoice_id)
			VALUES ($1, $2, $3) ON CONFLICT (idempotency_key) DO UPDATE
			SET idempotency_key = EXCLUDED.idempotency_key
			WHERE orders.total_cents = EXCLUDED.total_cents RETURNING id, invoice_id`, key, input.TotalCents, result.InvoiceID).Scan(&orderID, &result.InvoiceID)
		if errors.Is(err, sql.ErrNoRows) {
			fail(w, http.StatusConflict, "idempotency key reused with different total")
			return
		}
		if err != nil {
			log.Printf("insert order: %v", err)
			fail(w, http.StatusInternalServerError, "database error")
			return
		}
		respond(w, http.StatusCreated, struct {
			OrderID   int `json:"orderId"`
			InvoiceID int `json:"invoiceId"`
		}{orderID, result.InvoiceID})
	}
}

func initializeDatabase(ctx context.Context, db *sql.DB) error {
	_, err := db.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS invoices (
			id SERIAL PRIMARY KEY, idempotency_key TEXT NOT NULL UNIQUE, total_cents INTEGER NOT NULL
		); CREATE TABLE IF NOT EXISTS orders (
			id SERIAL PRIMARY KEY, idempotency_key TEXT NOT NULL UNIQUE, total_cents INTEGER NOT NULL,
			invoice_id INTEGER NOT NULL REFERENCES invoices(id)
		)`)
	return err
}

func main() {
	if len(os.Args) != 2 {
		log.Fatal("usage: go run . billing|checkout|migrate")
	}
	mode := os.Args[1]
	if mode != "billing" && mode != "checkout" && mode != "migrate" {
		log.Fatal("unknown mode")
	}
	port := os.Getenv("PORT")
	if port == "" && mode != "migrate" {
		log.Fatal("PORT is required")
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	var db *sql.DB
	if os.Getenv("DATABASE_URL") == "" {
		log.Fatal("DATABASE_URL is required")
	}
	var err error
	db, err = sql.Open("postgres", os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	err = initializeDatabase(ctx, db)
	if err != nil {
		log.Fatalf("initialize database: %v", err)
	}
	if mode == "migrate" {
		return
	}
	if mode == "billing" {
		mux.HandleFunc("POST /invoices", billing(db))
	} else {
		target, err := url.Parse(os.Getenv("BILLING_URL"))
		if err != nil || target == nil || (target.Scheme != "http" && target.Scheme != "https") || target.Host == "" {
			log.Fatal("valid BILLING_URL is required")
		}
		mux.HandleFunc("POST /orders", checkout(db, target.String()))
	}
	server := &http.Server{Addr: "127.0.0.1:" + port, Handler: mux, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 10 * time.Second, IdleTimeout: 30 * time.Second}
	log.Printf("%s listening on %s", mode, server.Addr)
	if err := server.ListenAndServe(); err != nil {
		log.Fatal(fmt.Errorf("serve: %w", err))
	}
}
