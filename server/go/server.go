// HTTP server with:
//
//	POST /api/migrations       browser -> your server -> Migrata (the key stays here)
//	GET  /api/migrations/{id}  status for the browser
//	POST /webhooks/migrata     signed webhook receiver
package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"sync"
	"time"
)

var idPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,100}$`)

// IMPORTANT: in a real app, authenticate your own user on the /api routes and
// check that they may start a migration. This example leaves that out.
func serve() {
	api, err := NewClient()
	if err != nil {
		log.Fatal(err)
	}
	secret := os.Getenv("MIGRATA_WEBHOOK_SECRET")
	var seen sync.Map // use a database or cache in production

	mux := http.NewServeMux() // Go 1.22+ method and wildcard patterns

	mux.HandleFunc("POST /api/migrations", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Kind    string          `json:"kind"`
			Request json.RawMessage `json:"request"`
		}
		err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 100<<10)).Decode(&in)
		kind, ok := Kinds[in.Kind]
		if err != nil || !ok || len(in.Request) == 0 || in.Request[0] != '{' {
			writeJSON(w, 400, []byte(`{"code":"invalid_body","message":"kind must be mail, files, calendars or contacts."}`))
			return
		}
		proxy(w, api, http.MethodPost, kind.Path, in.Request)
	})

	mux.HandleFunc("GET /api/migrations/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if !idPattern.MatchString(id) {
			writeJSON(w, 400, []byte(`{"code":"invalid_id","message":"Bad id."}`))
			return
		}
		proxy(w, api, http.MethodGet, "/v1/"+id, nil)
	})

	mux.HandleFunc("POST /webhooks/migrata", func(w http.ResponseWriter, r *http.Request) {
		raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20)) // verify the raw bytes
		if err != nil || !VerifySignature(raw, r.Header.Get("X-MailMigrata-Timestamp"),
			r.Header.Get("X-MailMigrata-Signature"), secret, time.Now()) {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.WriteHeader(http.StatusOK) // answer fast; work after
		if d := r.Header.Get("X-MailMigrata-Delivery"); d != "" {
			if _, dup := seen.LoadOrStore(d, true); dup { // retries can repeat a delivery
				return
			}
		}
		go handleEvent(raw)
	})

	addr := "127.0.0.1:" + envOr("PORT", "3000")
	log.Printf("Listening on http://%s", addr)
	log.Fatal(http.ListenAndServe(addr, mux))
}

func proxy(w http.ResponseWriter, api *Client, method, path string, body []byte) {
	status, data, err := api.Raw(method, path, body)
	if err != nil {
		log.Print(err)
		writeJSON(w, 502, []byte(`{"code":"upstream_error","message":"Could not reach the Migrata API."}`))
		return
	}
	writeJSON(w, status, data)
}

func writeJSON(w http.ResponseWriter, status int, body []byte) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = w.Write(body)
}

// VerifySignature checks X-MailMigrata-Signature: sha256=hex(HMAC_SHA256(secret, "{timestamp}.{body}")).
func VerifySignature(raw []byte, timestamp, signature, secret string, now time.Time) bool {
	if secret == "" || timestamp == "" || signature == "" {
		return false
	}
	ts, err := strconv.ParseInt(timestamp, 10, 64)
	if err != nil || math.Abs(float64(now.Unix()-ts)) > 300 { // 5 minute window
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(timestamp + "."))
	mac.Write(raw)
	expected := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(expected), []byte(signature))
}

func handleEvent(raw []byte) {
	var e struct {
		Event string    `json:"event"`
		Data  Migration `json:"data"`
	}
	if json.Unmarshal(raw, &e) != nil {
		return
	}
	switch e.Event {
	case "migration.completed":
		log.Printf("Job %s completed", e.Data.ID)
	case "migration.failed":
		log.Printf("Job %s failed: %s", e.Data.ID, deref(e.Data.Error))
	default:
		log.Printf("%s for %s: %s", e.Event, e.Data.ID, e.Data.Status)
	}
}

func envOr(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}
