// A small Migrata Systems API client using only the Go standard library.
// Keep the API key on the server. Never ship it to a browser or mobile app.
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

// Kind maps a job kind to its create and validate paths.
type Kind struct{ Path, ValidatePath string }

var Kinds = map[string]Kind{
	"mail":      {"/v1", "/v1/validate-credentials"},
	"files":     {"/v1/files", "/v1/files/validate"},
	"calendars": {"/v1/calendars", "/v1/calendars/validate"},
	"contacts":  {"/v1/contacts", "/v1/contacts/validate"},
}

// Terminal statuses: the job will not change again.
var Terminal = map[string]bool{"Completed": true, "CompletedWithErrors": true, "Failed": true, "Cancelled": true}

// Migration is the status object returned by create and GET /v1/{id}.
type Migration struct {
	ID                          string  `json:"id"`
	Kind                        string  `json:"kind,omitempty"`
	Name                        string  `json:"name"`
	Status                      string  `json:"status"`
	StatusMessage               *string `json:"statusMessage"`
	SourceAuthorizationURL      string  `json:"sourceAuthorizationUrl,omitempty"`
	DestinationAuthorizationURL string  `json:"destinationAuthorizationUrl,omitempty"`
	TotalMessages               int64   `json:"totalMessages"`
	MessagesCopied              int64   `json:"messagesCopied"`
	TotalSizeBytes              int64   `json:"totalSizeBytes"`
	SizeBytesCopied             *int64  `json:"sizeBytesCopied"`
	CreatedAt                   string  `json:"createdAt"`
	StartedAt                   *string `json:"startedAt"`
	CompletedAt                 *string `json:"completedAt"`
	Error                       *string `json:"error"`
}

// SideCheck is one side of a validate response.
type SideCheck struct {
	Verified      bool    `json:"verified"`
	ProviderName  *string `json:"providerName"`
	FailureReason *string `json:"failureReason"`
	Message       *string `json:"message"`
}

type Validation struct {
	Source      *SideCheck `json:"source"`
	Destination *SideCheck `json:"destination"`
}

// APIError carries the API's {code, message, details} envelope.
type APIError struct {
	Status  int
	Code    string              `json:"code"`
	Message string              `json:"message"`
	Details map[string][]string `json:"details"`
}

func (e *APIError) Error() string {
	return fmt.Sprintf("migrata API %d: %s %s", e.Status, e.Code, e.Message)
}

type Client struct {
	Base string
	Key  string
	HTTP *http.Client
}

func NewClient() (*Client, error) {
	key := os.Getenv("MIGRATA_API_KEY")
	if key == "" {
		return nil, fmt.Errorf("set MIGRATA_API_KEY")
	}
	base := os.Getenv("MIGRATA_API_BASE")
	if base == "" {
		base = "https://api.migrata.systems"
	}
	return &Client{Base: strings.TrimRight(base, "/"), Key: key, HTTP: &http.Client{Timeout: 30 * time.Second}}, nil
}

// Raw sends one request and returns the status and body without judging them.
func (c *Client) Raw(method, path string, body []byte) (int, []byte, error) {
	var rd io.Reader
	if body != nil {
		rd = bytes.NewReader(body)
	}
	req, err := http.NewRequest(method, c.Base+path, rd)
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("X-Api-Key", c.Key)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := c.HTTP.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer res.Body.Close()
	out, err := io.ReadAll(res.Body)
	return res.StatusCode, out, err
}

// Call retries 429 and 5xx with exponential backoff and decodes into out.
func (c *Client) Call(method, path string, in, out any) error {
	var body []byte
	if in != nil {
		var err error
		if body, err = json.Marshal(in); err != nil {
			return err
		}
	}
	for attempt := 0; ; attempt++ {
		status, data, err := c.Raw(method, path, body)
		if err != nil {
			return err
		}
		if status < 400 {
			if out == nil || len(data) == 0 {
				return nil
			}
			return json.Unmarshal(data, out)
		}
		if (status == 429 || status >= 500) && attempt < 4 {
			time.Sleep(time.Second << attempt)
			continue
		}
		apiErr := &APIError{Status: status}
		_ = json.Unmarshal(data, apiErr)
		return apiErr
	}
}

// Request bodies are plain JSON objects, so a map keeps every provider's fields.
type Request = map[string]any

func (c *Client) Validate(kind string, req Request) (*Validation, error) {
	sides := Request{}
	for _, k := range []string{"source", "destination"} {
		if v, ok := req[k]; ok {
			sides[k] = v
		}
	}
	var v Validation
	return &v, c.Call(http.MethodPost, Kinds[kind].ValidatePath, sides, &v)
}

func (c *Client) Create(kind string, req Request) (*Migration, error) {
	var m Migration
	return &m, c.Call(http.MethodPost, Kinds[kind].Path, req, &m)
}

func (c *Client) Get(id string) (*Migration, error) {
	var m Migration
	return &m, c.Call(http.MethodGet, "/v1/"+url.PathEscape(id), nil, &m)
}
