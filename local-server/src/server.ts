import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { URL } from 'node:url';
import { loadConfig, type LocalServerConfig } from './config.js';
import { LocalCompassOrchestrator } from './orchestrator.js';
import { TRUSTED_SOURCE_DIRECTORY } from './seedKnowledge.js';
import { LocalKnowledgeAndSessionStore } from './store.js';
import { MetricsCollector } from './telemetry.js';
import type { ChatRequest } from './types.js';

export interface AppRuntime {
  config: LocalServerConfig;
  store: LocalKnowledgeAndSessionStore;
  metrics: MetricsCollector;
  orchestrator: LocalCompassOrchestrator;
  activeConfigVersion: string;
  configHistory: Array<{ version: string; note: string }>;
  rescheduleAutoRefresh: (
    enabled: boolean,
    intervalSeconds: number,
    mode: 'seed_snapshot' | 'live_sitemap',
  ) => ReturnType<LocalKnowledgeAndSessionStore['getCrawlStatus']>;
  stopAutoRefresh: () => void;
}

export function createRuntime(overrides: Partial<LocalServerConfig> = {}): AppRuntime {
  const config = loadConfig(overrides);
  const store = new LocalKnowledgeAndSessionStore(
    config.dataDir,
    config.sessionTtlSeconds,
    config.crawlIntervalHours,
  );
  const metrics = new MetricsCollector();
  const orchestrator = new LocalCompassOrchestrator(config, store, metrics);
  let autoTimer: NodeJS.Timeout | null = null;

  const stopAutoRefresh = () => {
    if (autoTimer) {
      clearInterval(autoTimer);
      autoTimer = null;
    }
  };

  const rescheduleAutoRefresh = (
    enabled: boolean,
    intervalSeconds: number,
    mode: 'seed_snapshot' | 'live_sitemap',
  ) => {
    stopAutoRefresh();
    const status = store.setAutoRefreshSchedule(enabled, intervalSeconds, mode);
    if (enabled) {
      const intervalMs = (status.auto_refresh_interval_seconds ?? 86400) * 1000;
      autoTimer = setInterval(() => {
        if (mode === 'live_sitemap') {
          void store
            .refreshLiveSitemap({
              trigger: 'scheduled_24h',
              allowedDomains: config.allowedDomains,
              maxUrls: 500,
            })
            .then(() => {
              orchestrator.refreshIndex();
            })
            .catch(() => {
              // Preserve existing index if scheduled live crawl encounters edge protection
            });
        } else {
          store.refresh({ mode: 'seed_snapshot', trigger: 'scheduled_24h' });
          orchestrator.refreshIndex();
        }
      }, intervalMs);
      autoTimer.unref();
    }
    return status;
  };

  return {
    config,
    store,
    metrics,
    orchestrator,
    activeConfigVersion: config.configVersion,
    configHistory: [
      { version: '2026.11.0', note: 'Initial seeded baseline' },
      { version: config.configVersion, note: 'Active AU Compass v1 release' },
    ],
    rescheduleAutoRefresh,
    stopAutoRefresh,
  };
}

class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function resolveCorsOrigin(req: http.IncomingMessage, allowedOrigins: string[]): string | null {
  if (allowedOrigins.includes('*')) return '*';
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (!origin) return allowedOrigins[0] ?? null;
  return allowedOrigins.includes(origin) ? origin : null;
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  payload: unknown,
  req?: http.IncomingMessage,
  allowedOrigins: string[] = ['*'],
): void {
  const body = status === 204 ? '' : JSON.stringify(payload);
  const corsOrigin = req ? resolveCorsOrigin(req, allowedOrigins) : '*';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Token',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Cache-Control': 'no-store',
  };
  if (process.env.APP_ENV && process.env.APP_ENV !== 'local') {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  if (corsOrigin) {
    headers['Access-Control-Allow-Origin'] = corsOrigin;
    if (corsOrigin !== '*') headers['Vary'] = 'Origin';
  }
  res.writeHead(status, headers);
  res.end(body);
}

async function readJsonBody(
  req: http.IncomingMessage,
  maxBytes = 65_536,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      throw new HttpError(413, 'Request payload exceeds maximum allowed size (64 KB).');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new HttpError(400, 'JSON request body must be an object.');
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'Malformed JSON request payload.');
  }
}

function getClientIp(req: http.IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'anonymous';
}

function verifyAdminAccess(
  req: http.IncomingMessage,
  runtime: AppRuntime,
): { ok: true } | { ok: false; status: number; detail: string } {
  const expected = runtime.config.adminToken;
  if (runtime.config.appEnv !== 'local' && (!expected || expected === 'local-admin-dev-token')) {
    return {
      ok: false,
      status: 503,
      detail: 'Admin API token is not securely configured for non-local environment.',
    };
  }
  if (!expected) return { ok: true };
  const provided = typeof req.headers['x-admin-token'] === 'string' ? req.headers['x-admin-token'] : '';
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  if (!crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 401, detail: 'Invalid or missing X-Admin-Token header.' };
  }
  return { ok: true };
}

export function createHttpServer(runtime: AppRuntime): http.Server {
  return http.createServer(async (req, res) => {
    const origins = runtime.config.corsOrigins;
    if (req.method === 'OPTIONS') {
      sendJson(res, 204, {}, req, origins);
      return;
    }

    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const pathname = url.pathname;
    const prefix = `/api/${runtime.config.apiVersion}`;

    try {
      if (req.method === 'GET' && pathname === '/health') {
        sendJson(res, 200, {
          status: 'ok',
          service: 'AU Compass Local Server',
          environment: runtime.config.appEnv,
          api_version: runtime.config.apiVersion,
          config_version: runtime.activeConfigVersion,
        }, req, origins);
        return;
      }

      if (req.method === 'GET' && pathname === `${prefix}/sources`) {
        sendJson(res, 200, {
          official_domain: 'https://www.au.bank.in',
          sources: TRUSTED_SOURCE_DIRECTORY,
        }, req, origins);
        return;
      }

      if (req.method === 'POST' && pathname === `${prefix}/chat`) {
        const rawBody = await readJsonBody(req);
        if (!rawBody.query || typeof rawBody.query !== 'string' || !rawBody.query.trim()) {
          sendJson(res, 422, { detail: 'query must be a non-empty string' }, req, origins);
          return;
        }
        if (rawBody.query.trim().length > 2000) {
          sendJson(res, 422, { detail: 'query exceeds maximum length of 2000 characters' }, req, origins);
          return;
        }
        if (rawBody.attachment_names !== undefined) {
          if (
            !Array.isArray(rawBody.attachment_names) ||
            rawBody.attachment_names.length > 10 ||
            rawBody.attachment_names.some((n) => typeof n !== 'string' || n.length > 120)
          ) {
            sendJson(res, 422, { detail: 'attachment_names must be an array of up to 10 short filenames' }, req, origins);
            return;
          }
        }
        const body = rawBody as unknown as ChatRequest;
        const clientId = getClientIp(req);
        const response = await runtime.orchestrator.handleChat(body, clientId);
        sendJson(res, 200, response, req, origins);
        return;
      }

      if (req.method === 'POST' && pathname === `${prefix}/search`) {
        const rawBody = await readJsonBody(req);
        if (!rawBody.query || typeof rawBody.query !== 'string' || !rawBody.query.trim()) {
          sendJson(res, 422, { detail: 'query must be a non-empty string' }, req, origins);
          return;
        }
        const topK = typeof rawBody.top_k === 'number' && rawBody.top_k >= 1 && rawBody.top_k <= 10 ? rawBody.top_k : 5;
        const t0 = performance.now();
        const result = await runtime.orchestrator.handleChat(
          {
            query: rawBody.query.trim(),
            conversation_id: typeof rawBody.conversation_id === 'string' ? rawBody.conversation_id : 'search-ephemeral',
            requested_date: typeof rawBody.requested_date === 'string' ? rawBody.requested_date : null,
          },
          getClientIp(req),
        );
        sendJson(res, 200, {
          api_version: runtime.config.apiVersion,
          query: rawBody.query.trim(),
          decision: result.decision,
          detected_language: result.detected_language,
          results: result.citations.slice(0, topK),
          retrieval_diagnostics: result.retrieval_diagnostics ?? null,
          latency_ms: Number((performance.now() - t0).toFixed(2)),
        }, req, origins);
        return;
      }

      if (req.method === 'GET' && pathname.startsWith(`${prefix}/sessions/`)) {
        const convId = decodeURIComponent(pathname.slice(`${prefix}/sessions/`.length));
        const session = runtime.store.getSession(convId);
        sendJson(res, 200, {
          conversation_id: session.conversationId,
          last_category: session.lastCategory,
          last_product_tags: session.lastProductTags,
          turn_count: session.turns.length,
          expires_at: session.expiresAt,
        }, req, origins);
        return;
      }

      if (req.method === 'POST' && pathname === `${prefix}/feedback`) {
        const body = await readJsonBody(req);
        const rating = body.rating === 'not_helpful' ? 'not_helpful' : body.rating === 'helpful' ? 'helpful' : null;
        if (!rating) {
          sendJson(res, 422, { detail: 'rating must be "helpful" or "not_helpful"' }, req, origins);
          return;
        }
        const convId = typeof body.conversation_id === 'string' && body.conversation_id.trim() ? body.conversation_id.trim() : 'default';
        const comment = typeof body.comment === 'string' ? body.comment.trim() : undefined;
        const saved = runtime.store.recordFeedback(convId, rating, comment);
        sendJson(res, 201, saved, req, origins);
        return;
      }

      if (req.method === 'GET' && pathname === `${prefix}/admin/feedback`) {
        if (runtime.config.appEnv !== 'local') {
          const auth = verifyAdminAccess(req, runtime);
          if (!auth.ok) {
            sendJson(res, auth.status, { detail: auth.detail }, req, origins);
            return;
          }
        }
        const list = runtime.store.listFeedback();
        sendJson(res, 200, {
          total: list.length,
          helpful: list.filter((f) => f.rating === 'helpful').length,
          not_helpful: list.filter((f) => f.rating === 'not_helpful').length,
          entries: list.slice(0, 100),
        }, req, origins);
        return;
      }

      if (req.method === 'DELETE' && pathname.startsWith(`${prefix}/sessions/`)) {
        const convId = decodeURIComponent(pathname.slice(`${prefix}/sessions/`.length));
        runtime.store.deleteSession(convId);
        sendJson(res, 200, { status: 'deleted', conversation_id: convId }, req, origins);
        return;
      }

      if (req.method === 'POST' && pathname === `${prefix}/voice/transcribe`) {
        const maxAudioBytes = 5 * 1024 * 1024;
        let receivedBytes = 0;
        for await (const chunk of req) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          receivedBytes += buf.length;
          if (receivedBytes > maxAudioBytes) {
            throw new HttpError(413, 'Audio upload exceeds 5 MB limit.');
          }
        }
        sendJson(res, 200, {
          transcript: '',
          detected_language: 'EN',
          provider: 'local_browser_speech_recommended',
          note:
            'Audio upload received. Enable Amazon Transcribe in AWS mode or use live Web Speech API dictation in the AU Compass composer.',
        }, req, origins);
        return;
      }

      if (req.method === 'GET' && pathname === `${prefix}/admin/crawl/status`) {
        if (runtime.config.appEnv !== 'local') {
          const auth = verifyAdminAccess(req, runtime);
          if (!auth.ok) {
            sendJson(res, auth.status, { detail: auth.detail }, req, origins);
            return;
          }
        }
        sendJson(res, 200, runtime.store.getCrawlStatus(), req, origins);
        return;
      }

      if (req.method === 'POST' && pathname === `${prefix}/admin/crawl/schedule`) {
        const auth = verifyAdminAccess(req, runtime);
        if (!auth.ok) {
          sendJson(res, auth.status, { detail: auth.detail }, req, origins);
          return;
        }
        const body = await readJsonBody(req);
        const enabled = typeof body.enabled === 'boolean' ? body.enabled : true;
        const intervalSeconds =
          typeof body.interval_seconds === 'number' && Number.isFinite(body.interval_seconds)
            ? body.interval_seconds
            : runtime.config.crawlIntervalHours * 3600;
        const mode = body.mode === 'live_sitemap' ? 'live_sitemap' : 'seed_snapshot';
        const status = runtime.rescheduleAutoRefresh(enabled, intervalSeconds, mode);
        runtime.store.recordAuditLog(
          'crawl_schedule_updated',
          getClientIp(req),
          `enabled=${enabled}, interval_seconds=${intervalSeconds}, mode=${mode}`,
        );
        sendJson(res, 200, status, req, origins);
        return;
      }

      if (req.method === 'POST' && pathname === `${prefix}/admin/crawl/refresh`) {
        const auth = verifyAdminAccess(req, runtime);
        if (!auth.ok) {
          sendJson(res, auth.status, { detail: auth.detail }, req, origins);
          return;
        }
        const body = await readJsonBody(req);
        const mode =
          body.mode === 'local_snapshot_dir'
            ? 'local_snapshot_dir'
            : body.mode === 'live_sitemap'
              ? 'live_sitemap'
              : 'seed_snapshot';
        const status =
          mode === 'live_sitemap'
            ? await runtime.store.refreshLiveSitemap({
                trigger: 'admin_manual',
                allowedDomains: runtime.config.allowedDomains,
                sitemapUrl: typeof body.sitemap_url === 'string' ? body.sitemap_url : undefined,
                maxUrls: typeof body.max_urls === 'number' ? body.max_urls : 500,
              })
            : runtime.store.refresh({
                mode,
                trigger: 'admin_manual',
                snapshotDir: typeof body.snapshot_dir === 'string' ? body.snapshot_dir : undefined,
                snapshotRootDir:
                  runtime.config.appEnv === 'local' ? undefined : runtime.config.snapshotRootDir,
                maxUrls: typeof body.max_urls === 'number' ? body.max_urls : 5000,
              });
        runtime.orchestrator.refreshIndex();
        runtime.store.recordAuditLog(
          'crawl_refresh_triggered',
          getClientIp(req),
          `mode=${mode}, status=${status.status}, indexed=${status.urls_indexed}`,
        );
        sendJson(res, 200, status, req, origins);
        return;
      }

      if (req.method === 'GET' && pathname === `${prefix}/admin/crawl-jobs`) {
        if (runtime.config.appEnv !== 'local') {
          const auth = verifyAdminAccess(req, runtime);
          if (!auth.ok) {
            sendJson(res, auth.status, { detail: auth.detail }, req, origins);
            return;
          }
        }
        sendJson(res, 200, { jobs: runtime.store.listCrawlJobs() }, req, origins);
        return;
      }

      if (req.method === 'GET' && pathname === `${prefix}/admin/audit-logs`) {
        if (runtime.config.appEnv !== 'local') {
          const auth = verifyAdminAccess(req, runtime);
          if (!auth.ok) {
            sendJson(res, auth.status, { detail: auth.detail }, req, origins);
            return;
          }
        }
        sendJson(res, 200, { logs: runtime.store.listAuditLogs() }, req, origins);
        return;
      }

      if (req.method === 'GET' && pathname === `${prefix}/admin/documents`) {
        if (runtime.config.appEnv !== 'local') {
          const auth = verifyAdminAccess(req, runtime);
          if (!auth.ok) {
            sendJson(res, auth.status, { detail: auth.detail }, req, origins);
            return;
          }
        }
        const includeSuperseded = url.searchParams.get('include_superseded') === 'true';
        const searchQ = (url.searchParams.get('search') ?? '').trim().toLowerCase();
        const categoryFilter = (url.searchParams.get('category') ?? '').trim().toLowerCase();
        let docs = runtime.store.listDocuments(includeSuperseded);
        if (searchQ) {
          docs = docs.filter(
            (d) =>
              d.title.toLowerCase().includes(searchQ) ||
              d.canonical_url.toLowerCase().includes(searchQ) ||
              d.doc_id.toLowerCase().includes(searchQ),
          );
        }
        if (categoryFilter) {
          docs = docs.filter((d) => d.category.toLowerCase() === categoryFilter);
        }
        sendJson(res, 200, docs, req, origins);
        return;
      }

      if (req.method === 'GET' && pathname === `${prefix}/admin/facts`) {
        if (runtime.config.appEnv !== 'local') {
          const auth = verifyAdminAccess(req, runtime);
          if (!auth.ok) {
            sendJson(res, auth.status, { detail: auth.detail }, req, origins);
            return;
          }
        }
        sendJson(res, 200, runtime.store.listFacts(), req, origins);
        return;
      }

      if (req.method === 'GET' && pathname === `${prefix}/admin/conflicts`) {
        if (runtime.config.appEnv !== 'local') {
          const auth = verifyAdminAccess(req, runtime);
          if (!auth.ok) {
            sendJson(res, auth.status, { detail: auth.detail }, req, origins);
            return;
          }
        }
        sendJson(res, 200, runtime.store.listConflicts(), req, origins);
        return;
      }

      if (req.method === 'GET' && pathname === `${prefix}/admin/metrics`) {
        if (runtime.config.appEnv !== 'local') {
          const auth = verifyAdminAccess(req, runtime);
          if (!auth.ok) {
            sendJson(res, auth.status, { detail: auth.detail }, req, origins);
            return;
          }
        }
        sendJson(res, 200, {
          environment: runtime.config.appEnv,
          llm_provider: await runtime.orchestrator.getActiveLlmLabel(),
          config_version: runtime.activeConfigVersion,
          documents_current: runtime.store.listDocuments(false).length,
          documents_total_versions: runtime.store.listDocuments(true).length,
          telemetry: runtime.metrics.snapshot(),
        }, req, origins);
        return;
      }

      if (req.method === 'GET' && pathname === `${prefix}/admin/config`) {
        if (runtime.config.appEnv !== 'local') {
          const auth = verifyAdminAccess(req, runtime);
          if (!auth.ok) {
            sendJson(res, auth.status, { detail: auth.detail }, req, origins);
            return;
          }
        }
        sendJson(res, 200, {
          active_config_version: runtime.activeConfigVersion,
          api_version: runtime.config.apiVersion,
          max_output_tokens: runtime.config.maxOutputTokens,
          crawl_interval_hours: runtime.config.crawlIntervalHours,
          allowed_domains: runtime.config.allowedDomains,
          history: runtime.configHistory,
        }, req, origins);
        return;
      }

      if (req.method === 'POST' && pathname === `${prefix}/admin/config/rollback`) {
        const auth = verifyAdminAccess(req, runtime);
        if (!auth.ok) {
          sendJson(res, auth.status, { detail: auth.detail }, req, origins);
          return;
        }
        const body = await readJsonBody(req);
        const target = typeof body.target_version === 'string' ? body.target_version : '';
        if (!runtime.configHistory.some((h) => h.version === target)) {
          sendJson(res, 404, { detail: 'Target configuration version not found.' }, req, origins);
          return;
        }
        runtime.activeConfigVersion = target;
        runtime.configHistory.push({
          version: target,
          note: `Rollback: ${typeof body.reason === 'string' ? body.reason : 'Admin rollback'}`,
        });
        runtime.store.recordAuditLog(
          'config_rollback',
          getClientIp(req),
          `target_version=${target}`,
        );
        sendJson(res, 200, {
          status: 'rolled_back',
          active_config_version: runtime.activeConfigVersion,
          history: runtime.configHistory,
        }, req, origins);
        return;
      }

      if (req.method === 'GET' && pathname === `${prefix}/eval/summary`) {
        const reportPath = path.resolve(process.cwd(), '..', 'eval', 'results', 'latest_report.json');
        if (!fs.existsSync(reportPath)) {
          sendJson(res, 404, { detail: 'Benchmark report not yet generated. Run npm run eval.' }, req, origins);
          return;
        }
        sendJson(res, 200, JSON.parse(fs.readFileSync(reportPath, 'utf8')), req, origins);
        return;
      }

      sendJson(res, 404, { detail: `Route not found: ${req.method} ${pathname}` }, req, origins);
    } catch (err) {
      if (err instanceof HttpError) {
        sendJson(res, err.status, { detail: err.message }, req, origins);
        return;
      }
      if (err instanceof Error && err.message === 'RATE_LIMIT_EXCEEDED') {
        sendJson(res, 429, { detail: 'Rate limit exceeded. Please wait briefly before retrying.' }, req, origins);
        return;
      }
      sendJson(res, 500, {
        detail: err instanceof Error ? err.message : 'Internal server error',
      }, req, origins);
    }
  });
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'));

if (isEntrypoint) {
  const runtime = createRuntime();
  const server = createHttpServer(runtime);

  runtime.rescheduleAutoRefresh(
    true,
    runtime.config.crawlIntervalHours * 3600,
    'seed_snapshot',
  );

  server.listen(runtime.config.port, '0.0.0.0', () => {
    console.log(
      JSON.stringify({
        event: 'au_compass_local_server_started',
        url: `http://localhost:${runtime.config.port}`,
        environment: runtime.config.appEnv,
        llm_provider: runtime.config.llmProvider,
        documents_indexed: runtime.store.listDocuments(false).length,
      }),
    );
  });
}
