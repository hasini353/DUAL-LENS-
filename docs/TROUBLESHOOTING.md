# AU Compass — Troubleshooting & Recovery Guide

## 1. Local Startup Issues
- **Missing `node_modules`:** Run `npm ci` inside `local-server/`, `frontend/`, and `widget/` once, then run `npm run build` in `widget/`.
- **Port already in use (`8000`, `5173`, `4173`):** Inspect with `Get-NetTCPConnection -State Listen -LocalPort 8000,5173,4173` and stop the old process before restarting.
- **Seed text changed but old answer appears:** Delete the gitignored runtime cache `local-server/data/` and restart `local-server` (or trigger **Refresh Seed** inside `?admin=1` with `X-Admin-Token: local-admin-dev-token`).

## 2. Admin Modal / API Errors
- **HTTP `401 Invalid or missing X-Admin-Token`:** Enter `local-admin-dev-token` (local mode) or your `ADMIN_API_TOKEN` secret (Render/AWS) into the Admin Token field inside `?admin=1`.
- **HTTP `503 Admin API token is not securely configured`:** Expected fail-closed behavior when `APP_ENV != local` and `ADMIN_API_TOKEN` is missing or left at the default dev token.
- **HTTP `429 Rate limit exceeded`:** Wait briefly (per-client sliding window reset is 60 seconds).

## 3. Hindi / Devanagari Testing in Windows PowerShell 5.1
PowerShell 5.1 `Invoke-RestMethod` can corrupt non-ASCII UTF-8 JSON bodies unless encoded explicitly:
```powershell
$utf8 = [System.Text.Encoding]::UTF8.GetBytes('{"query":"फिक्स्ड डिपॉजिट पर वरिष्ठ नागरिकों को क्या लाभ मिलता है?"}')
Invoke-RestMethod -Method Post -Uri 'http://localhost:8000/api/v1/chat' -ContentType 'application/json; charset=utf-8' -Body $utf8
```

## 4. Widget Demo & Docker Notes
- **Widget `dist/index.d.ts` missing:** Run `cd widget; npm run build` (`vite build && tsc` emits declarations after Vite cleans `dist/`).
- **Docker/Render `/api/v1/eval/summary` returns `404`:** Ensure `EVAL_REPORT_PATH=/app/app/data/latest_eval_report.json` is set and `backend/app/data/latest_eval_report.json` is committed.
- **Python `backend/` imports `boto3`/`psycopg` failing in Docker:** Install optional cloud extras with `pip install -r backend/requirements-cloud.txt`.

## 5. Graceful Failure Behavior
- If Ollama or Bedrock is unavailable/times out, both backends fall back safely to deterministic `local_grounded` synthesis with full claim-level verification.
- If the backend API is unreachable, both the React frontend and Shadow DOM widget display explicit fallback/offline Preview notices rather than breaking the page.
