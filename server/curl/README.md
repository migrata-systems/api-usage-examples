# cURL + jq

The whole flow from a shell. Needs `curl` 7.76+ and `jq`.

```bash
export MIGRATA_API_KEY=mm_live_...
./quickstart.sh mail ../../requests/mail-imap.json
./quickstart.sh files ../../requests/files-dropbox-to-onedrive.json
```

One-off calls:

```bash
# Validate mailbox credentials
curl -sS https://api.migrata.systems/v1/validate-credentials \
  -H "X-Api-Key: $MIGRATA_API_KEY" -H "Content-Type: application/json" \
  -d '{"source":{"server":"imap.gmail.com","username":"alice@example.com","password":"app-password"}}'

# Read a job
curl -sS https://api.migrata.systems/v1/mig_8f3c1d2b5a -H "X-Api-Key: $MIGRATA_API_KEY"
```
