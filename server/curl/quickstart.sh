#!/usr/bin/env bash
# Validate, create and follow one migration with curl and jq.
#   MIGRATA_API_KEY=... ./quickstart.sh mail ../../requests/mail-imap.json
set -euo pipefail

BASE="${MIGRATA_API_BASE:-https://api.migrata.systems}"
: "${MIGRATA_API_KEY:?Set MIGRATA_API_KEY}"
kind="${1:-}"; file="${2:-}"
case "$kind" in
  mail)      create=/v1;           validate=/v1/validate-credentials ;;
  files)     create=/v1/files;     validate=/v1/files/validate ;;
  calendars) create=/v1/calendars; validate=/v1/calendars/validate ;;
  contacts)  create=/v1/contacts;  validate=/v1/contacts/validate ;;
  *) echo "Usage: $0 <mail|files|calendars|contacts> <request.json>" >&2; exit 2 ;;
esac

api() { # api METHOD PATH [JSON]
  curl -sS --fail-with-body -X "$1" "$BASE$2" \
    -H "X-Api-Key: $MIGRATA_API_KEY" -H "Content-Type: application/json" ${3:+--data-binary "$3"}
}

# 1. Pre-flight. Wrong credentials are the most common reason a job fails.
api POST "$validate" "$(jq -c '{source, destination}' "$file")" \
  | jq -r 'to_entries[] | select(.value) | "\(.key): \(if .value.verified then "OK" else "FAILED (\(.value.failureReason))" end) \(.value.message // "")"'

# 2. Create the job.
job=$(api POST "$create" "$(jq -c . "$file")")
id=$(jq -r .id <<<"$job"); status=$(jq -r .status <<<"$job")
echo "Created $id ($status)"

# 3. OAuth accounts must consent in a browser. Never send the API key on these links.
jq -r 'select(.status == "awaiting_authorization")
  | (.sourceAuthorizationUrl // empty | "Open to authorize the source:      \(.)"),
    (.destinationAuthorizationUrl // empty | "Open to authorize the destination: \(.)")' <<<"$job"

# 4. Poll (or use webhooks instead).
while [[ "$status" != Completed && "$status" != CompletedWithErrors && "$status" != Failed && "$status" != Cancelled ]]; do
  sleep "${POLL_SECONDS:-10}"
  job=$(api GET "/v1/$id")
  status=$(jq -r .status <<<"$job")
  jq -r '"\(now | todate) \(.status)\(if (.totalMessages // 0) > 0 then " \(.messagesCopied)/\(.totalMessages)" else "" end)"' <<<"$job"
done
[[ "$status" == Completed ]] && echo "Done." || echo "Ended: $status $(jq -r '.error // ""' <<<"$job")"
