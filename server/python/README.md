# Python: requests + FastAPI

- `migrata.py`: a small client on `requests`. Retries 429 and 5xx with backoff.
- `quickstart.py`: validate, create and follow one migration from the command line.
- `server.py`: a FastAPI server for the [browser examples](../../client/) and a signed webhook receiver.
  The `verify_signature` function works the same in Flask or Django: pass it `request.get_data()` or `request.body`.

```bash
python -m venv .venv && . .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
export MIGRATA_API_KEY=mm_live_...
python quickstart.py mail ../../requests/mail-imap.json

export MIGRATA_WEBHOOK_SECRET=...              # the clientWebhookApiKey on your API key
uvicorn server:app --port 3000
```

Try it with no key against the [local mock](../../tools/): set `MIGRATA_API_BASE=http://127.0.0.1:8787` and any `MIGRATA_API_KEY`.
