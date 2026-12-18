# AU Compass — Prototype Deployment & Submission Guide (Zero Cloud Credits → AWS Sandbox)

## Phase 1: Prototype Submission Phase (Zero AWS Credits Required)

Before you receive AWS credits from shortlisting, you can run and deploy the complete AU Compass prototype for **$0**:

### Option A: One-Command Local Demo (With Local Ollama `llama3.2:3b`)
1. Start Ollama (`ollama serve` — `llama3.2:3b` is already pulled).
2. Run `.\start-local.ps1` from the repository root:
   - **Customer Web App:** http://localhost:5173/
   - **Evaluator Admin Console:** http://localhost:5173/?admin=1
   - **Embeddable Shadow DOM Widget Demo:** http://localhost:4173/demo.html
   - **API Health & OpenAPI Docs:** http://localhost:8000/health

### Option B: Free Public Live URL (Render Blueprint or Render + Vercel, $0)
1. **Push Updated Code to GitHub (`origin`: `https://github.com/yaswanth42/demo.git`):**
   ```powershell
   git add -A
   git commit -m "Harden AU Compass security, dual-engine fusion, and deploy config"
   git push origin main
   ```
2. **Deploy Full Stack via Render Blueprint (`render.yaml`, $0):**
   - In Render Dashboard → **New +** → **Blueprint** → select your GitHub repo (`yaswanth42/demo`).
   - [`render.yaml`](../render.yaml) creates both:
     - `au-compass-api` (Python FastAPI via [`backend/Dockerfile`](../backend/Dockerfile), `APP_ENV=prod`, auto-generated secret `ADMIN_API_TOKEN`)
     - `au-compass-frontend` (Static React SPA with `VITE_API_BASE_URL` automatically wired to `au-compass-api` via `fromService`)
   - Once live, verify `https://<your-render-api>.onrender.com/health`.
   - **Post-Deploy Security Lock-down (Recommended):** In Render Dashboard for `au-compass-api` → **Environment**, change `CORS_ORIGINS` from `*` to your exact frontend origin (`https://<your-frontend-url>`), and copy the auto-generated `ADMIN_API_TOKEN` when signing into `?admin=1`.
3. **Alternative Frontend Host (Vercel Free Tier):**
   - Import `frontend/` into Vercel ([`frontend/vercel.json`](../frontend/vercel.json) included).
   - Set environment variable `VITE_API_BASE_URL=https://<your-render-api>.onrender.com`.
   - For the embeddable widget, host `widget/dist/au-compass-widget.umd.js` on Vercel/GitHub Pages and pass `apiBaseUrl: 'https://<your-render-api>.onrender.com'`.

### Prototype Submission Assets Checklist
- **GitHub Repository:** Complete code (`backend/`, `local-server/`, `frontend/`, `widget/`, `eval/`, `infra/`, `docs/`, `sample-snapshot/`).
- **Evaluation Report:** [`eval/EVALUATION_REPORT.md`](../eval/EVALUATION_REPORT.md) + measured [`eval/results/latest_report.md`](../eval/results/latest_report.md) (56 cases across all 8 required categories).
- **Admin / Crawl Demo:** Open `http://localhost:5173/?admin=1` (or `?admin=1` on your deployed URL) to inspect crawl status, trigger manual refresh, arm the fixed-interval scheduler, or test `sample-snapshot/` ingestion (`POST /api/v1/admin/crawl/refresh`).

---

## Phase 2: Post-Shortlist Deployment (With Competition AWS Credits)

Once shortlisted and granted the isolated AWS sandbox (`ap-south-1` + Amazon Bedrock access):
1. Deploy serverless infrastructure:
   ```powershell
   .\infra\deploy.ps1 -Profile team -Environment dev
   ```
2. Point `VITE_API_BASE_URL` and `<au-compass-widget api-base-url="...">` to the output `ApiEndpoint` from CloudFormation.
3. Enable Amazon Bedrock (`LLM_PROVIDER=bedrock`) + Bedrock Guardrails (`BEDROCK_GUARDRAIL_ID`) and expand the benchmark toward 300 questions with two-reviewer `0–2` scoring.
4. Teardown cleanly after evaluation:
   ```powershell
   .\infra\destroy.ps1 -Profile team -StackName au-compass-dev
   ```
