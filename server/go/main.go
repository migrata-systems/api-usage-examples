// go run . quickstart <mail|files|calendars|contacts> <request.json>
// go run . serve
package main

import (
	"encoding/json"
	"fmt"
	"log"
	"os"
	"strconv"
	"time"
)

func main() {
	if len(os.Args) >= 2 && os.Args[1] == "serve" {
		serve()
		return
	}
	if len(os.Args) != 4 || os.Args[1] != "quickstart" {
		fmt.Fprintln(os.Stderr, "Usage: go run . quickstart <mail|files|calendars|contacts> <request.json>\n       go run . serve")
		os.Exit(2)
	}
	if err := quickstart(os.Args[2], os.Args[3]); err != nil {
		log.Fatal(err)
	}
}

func quickstart(kind, file string) error {
	if _, ok := Kinds[kind]; !ok {
		return fmt.Errorf("unknown kind %q", kind)
	}
	raw, err := os.ReadFile(file)
	if err != nil {
		return err
	}
	var req Request
	if err := json.Unmarshal(raw, &req); err != nil {
		return err
	}
	api, err := NewClient()
	if err != nil {
		return err
	}

	// 1. Pre-flight. Wrong credentials are the most common reason a job fails.
	check, err := api.Validate(kind, req)
	if err != nil {
		return err
	}
	for name, side := range map[string]*SideCheck{"source": check.Source, "destination": check.Destination} {
		if side == nil {
			continue
		}
		state := "OK"
		if !side.Verified {
			state = "FAILED (" + deref(side.FailureReason) + ")"
		}
		fmt.Printf("%s: %s %s\n", name, state, deref(side.Message))
	}

	// 2. Create the job.
	job, err := api.Create(kind, req)
	if err != nil {
		return err
	}
	fmt.Printf("Created %s (%s)\n", job.ID, job.Status)

	// 3. OAuth accounts must consent in a browser. Never send the API key on these links.
	if job.Status == "awaiting_authorization" {
		if job.SourceAuthorizationURL != "" {
			fmt.Println("Open to authorize the source:     ", job.SourceAuthorizationURL)
		}
		if job.DestinationAuthorizationURL != "" {
			fmt.Println("Open to authorize the destination:", job.DestinationAuthorizationURL)
		}
	}

	// 4. Poll (or use webhooks instead, see server.go).
	interval := 10 * time.Second
	if s, err := strconv.ParseFloat(os.Getenv("POLL_SECONDS"), 64); err == nil {
		interval = time.Duration(s * float64(time.Second))
	}
	for !Terminal[job.Status] {
		time.Sleep(interval)
		if job, err = api.Get(job.ID); err != nil {
			return err
		}
		progress := ""
		if job.TotalMessages > 0 {
			progress = fmt.Sprintf(" %d/%d", job.MessagesCopied, job.TotalMessages)
		}
		fmt.Printf("%s %s%s\n", time.Now().UTC().Format(time.RFC3339), job.Status, progress)
	}
	if job.Status == "Completed" {
		fmt.Println("Done.")
	} else {
		fmt.Printf("Ended: %s %s\n", job.Status, deref(job.Error))
	}
	return nil
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
