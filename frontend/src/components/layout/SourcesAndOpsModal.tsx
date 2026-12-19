import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { getApiBaseUrl } from '../../services/apiChatResponseService';
import {
  TRUSTED_AU_BANK_SOURCES,
  type OfficialContentGroup,
} from '../../services/trustedSources';
import './SourcesAndOpsModal.css';

interface CrawlStatusDTO {
  job_id: string;
  trigger?: string;
  status: string;
  last_successful_update: string | null;
  next_scheduled_refresh: string;
  urls_discovered?: number;
  urls_indexed: number;
  urls_skipped_excluded?: number;
  redirects_resolved?: number;
  duplicates_collapsed?: number;
  stale_documents: number;
  unresolved_conflicts: number;
  crawl_status?: string;
  indexing_status?: string;
  duration_ms?: number;
  auto_refresh_enabled?: boolean;
  auto_refresh_interval_seconds?: number;
  auto_refresh_mode?: 'seed_snapshot' | 'live_sitemap';
}

interface AdminMetricsDTO {
  environment: string;
  llm_provider: string;
  config_version: string;
  documents_current: number;
  telemetry: {
    total_requests: number;
    p50_latency_ms: number;
    p95_latency_ms: number;
    p99_latency_ms?: number;
    error_rate?: number;
    avg_cost_per_interaction_usd: number;
    guardrail_blocks: number;
  };
}

interface ConflictDTO {
  conflict_id: string;
  product_slug: string;
  metric_name: string;
  values: string[];
  source_urls: string[];
  resolution_status: string;
}

interface EvalSummaryDTO {
  sample_size: number;
  decision_accuracy: number;
  grounded_rate: number;
  hallucination_rate: number;
  recall_at_5: number;
  p50_latency_ms: number;
  p95_latency_ms: number;
}

interface AdminConfigDTO {
  active_config_version: string;
  history: Array<{ version: string; note: string }>;
}

export interface SourcesAndOpsModalProps {
  open: boolean;
  onClose: () => void;
}

const CONTENT_GROUPS: readonly OfficialContentGroup[] = [
  'Product pages',
  'Service fees & charges',
  'Notice board & regulatory updates',
  'FAQs & support',
  'Policies & disclosures',
];

const EMBED_SNIPPET = `<!-- Host dist/au-compass-widget.umd.js from your static host or CDN -->
<script src="/dist/au-compass-widget.umd.js"></script>
<script>
  window.AUCompass.init({
    apiBaseUrl: '${getApiBaseUrl()}',
    apiVersion: 'v1',
    placement: 'bottom-right',
    brandName: 'AU Compass',
    defaultLanguage: 'AUTO'
  });
</script>`;

export function SourcesAndOpsModal({ open, onClose }: SourcesAndOpsModalProps) {
  const [activeTab, setActiveTab] = useState<'sources' | 'ops' | 'embed'>('sources');
  const [crawlStatus, setCrawlStatus] = useState<CrawlStatusDTO | null>(null);
  const [metrics, setMetrics] = useState<AdminMetricsDTO | null>(null);
  const [conflicts, setConflicts] = useState<ConflictDTO[]>([]);
  const [crawlJobs, setCrawlJobs] = useState<CrawlStatusDTO[]>([]);
  const [auditLogs, setAuditLogs] = useState<Array<{ id: string; timestamp: string; action: string; actor: string; details: string }>>([]);
  const [adminDocs, setAdminDocs] = useState<Array<{ doc_id: string; title: string; canonical_url: string; version: number; status: string; effective_date: string }>>([]);
  const [docSearch, setDocSearch] = useState<string>('');
  const [factsCount, setFactsCount] = useState<number>(0);
  const [evalSummary, setEvalSummary] = useState<EvalSummaryDTO | null>(null);
  const [adminConfig, setAdminConfig] = useState<AdminConfigDTO | null>(null);
  const [backendOnline, setBackendOnline] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [copiedEmbed, setCopiedEmbed] = useState<boolean>(false);
  const [autoEnabled, setAutoEnabled] = useState<boolean>(true);
  const [autoIntervalSec, setAutoIntervalSec] = useState<number>(86400);
  const [autoMode, setAutoMode] = useState<'seed_snapshot' | 'live_sitemap'>('seed_snapshot');
  const [scheduleSavedMsg, setScheduleSavedMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [adminToken, setAdminToken] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem('au_compass_admin_token') ?? '';
    } catch {
      return '';
    }
  });
  const [actionError, setActionError] = useState<string | null>(null);

  const buildAdminHeaders = (includeJson = false): Record<string, string> => {
    const headers: Record<string, string> = {};
    if (includeJson) headers['Content-Type'] = 'application/json';
    if (adminToken.trim()) headers['X-Admin-Token'] = adminToken.trim();
    return headers;
  };

  const handleAdminTokenChange = (nextToken: string) => {
    setAdminToken(nextToken);
    try {
      if (nextToken) {
        window.sessionStorage.setItem('au_compass_admin_token', nextToken);
      } else {
        window.sessionStorage.removeItem('au_compass_admin_token');
      }
    } catch {
      // Ignore storage access restrictions
    }
  };

  const loadBackendStatus = async (syncScheduleInputs = false) => {
    const base = getApiBaseUrl();
    const adminHeaders = buildAdminHeaders(false);
    try {
      const [crawlRes, metricsRes, conflictsRes, factsRes, configRes, evalRes, jobsRes, auditRes, docsRes] =
        await Promise.all([
          fetch(`${base}/api/v1/admin/crawl/status`, { headers: adminHeaders }),
          fetch(`${base}/api/v1/admin/metrics`, { headers: adminHeaders }),
          fetch(`${base}/api/v1/admin/conflicts`, { headers: adminHeaders }),
          fetch(`${base}/api/v1/admin/facts`, { headers: adminHeaders }),
          fetch(`${base}/api/v1/admin/config`, { headers: adminHeaders }),
          fetch(`${base}/api/v1/eval/summary`),
          fetch(`${base}/api/v1/admin/crawl-jobs`, { headers: adminHeaders }),
          fetch(`${base}/api/v1/admin/audit-logs`, { headers: adminHeaders }),
          fetch(`${base}/api/v1/admin/documents?include_superseded=true`, { headers: adminHeaders }),
        ]);
      if (!crawlRes.ok || !metricsRes.ok) {
        setBackendOnline(false);
        return;
      }
      const nextCrawl = (await crawlRes.json()) as CrawlStatusDTO;
      setCrawlStatus(nextCrawl);
      if (syncScheduleInputs) {
        setAutoEnabled(nextCrawl.auto_refresh_enabled ?? true);
        setAutoIntervalSec(nextCrawl.auto_refresh_interval_seconds ?? 86400);
        setAutoMode(nextCrawl.auto_refresh_mode ?? 'seed_snapshot');
      }
      setMetrics((await metricsRes.json()) as AdminMetricsDTO);
      if (conflictsRes.ok) {
        setConflicts((await conflictsRes.json()) as ConflictDTO[]);
      }
      if (factsRes.ok) {
        const facts = (await factsRes.json()) as unknown[];
        setFactsCount(Array.isArray(facts) ? facts.length : 0);
      }
      if (configRes.ok) {
        setAdminConfig((await configRes.json()) as AdminConfigDTO);
      }
      if (evalRes.ok) {
        setEvalSummary((await evalRes.json()) as EvalSummaryDTO);
      }
      if (jobsRes.ok) {
        const jData = (await jobsRes.json()) as { jobs?: CrawlStatusDTO[] };
        setCrawlJobs(Array.isArray(jData.jobs) ? jData.jobs.slice(0, 8) : []);
      }
      if (auditRes.ok) {
        const aData = (await auditRes.json()) as { logs?: Array<{ id: string; timestamp: string; action: string; actor: string; details: string }> };
        setAuditLogs(Array.isArray(aData.logs) ? aData.logs.slice(0, 8) : []);
      }
      if (docsRes.ok) {
        const dList = (await docsRes.json()) as Array<{ doc_id: string; title: string; canonical_url: string; version: number; status: string; effective_date: string }>;
        setAdminDocs(Array.isArray(dList) ? dList : []);
      }
      setBackendOnline(true);
    } catch {
      setBackendOnline(false);
    }
  };

  useEffect(() => {
    if (!open) {
      return;
    }
    void loadBackendStatus(true);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || activeTab !== 'ops') {
      return;
    }
    const pollTimer = window.setInterval(() => {
      void loadBackendStatus(false);
    }, 5000);
    const tickTimer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(pollTimer);
      window.clearInterval(tickTimer);
    };
  }, [open, activeTab]);

  if (!open) {
    return null;
  }

  const handleManualRefresh = async (mode: 'seed_snapshot' | 'live_sitemap') => {
    const label = mode === 'live_sitemap' ? 'live AU Bank sitemap crawl' : 'seed snapshot refresh';
    if (!window.confirm(`Run an on-demand ${label} now?`)) {
      return;
    }
    setRefreshing(true);
    setActionError(null);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/v1/admin/crawl/refresh`, {
        method: 'POST',
        headers: buildAdminHeaders(true),
        body: JSON.stringify(
          mode === 'live_sitemap'
            ? { mode: 'live_sitemap', max_urls: 500 }
            : { mode: 'seed_snapshot' },
        ),
      });
      if (res.ok) {
        setCrawlStatus((await res.json()) as CrawlStatusDTO);
        await loadBackendStatus();
      } else {
        setActionError(`Refresh rejected (HTTP ${res.status}): check X-Admin-Token.`);
      }
    } finally {
      setRefreshing(false);
    }
  };

  const handleConfigRollback = async (targetVersion: string) => {
    setRefreshing(true);
    setActionError(null);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/v1/admin/config/rollback`, {
        method: 'POST',
        headers: buildAdminHeaders(true),
        body: JSON.stringify({
          target_version: targetVersion,
          reason: 'Triggered from AU Compass Ops Console',
        }),
      });
      if (res.ok) {
        await loadBackendStatus();
      } else {
        setActionError(`Rollback rejected (HTTP ${res.status}): check X-Admin-Token.`);
      }
    } finally {
      setRefreshing(false);
    }
  };

  const handleSaveSchedule = async () => {
    setRefreshing(true);
    setScheduleSavedMsg(null);
    setActionError(null);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/v1/admin/crawl/schedule`, {
        method: 'POST',
        headers: buildAdminHeaders(true),
        body: JSON.stringify({
          enabled: autoEnabled,
          interval_seconds: autoIntervalSec,
          mode: autoMode,
        }),
      });
      if (res.ok) {
        const updated = (await res.json()) as CrawlStatusDTO;
        setCrawlStatus(updated);
        setScheduleSavedMsg(
          autoEnabled
            ? `Auto-trigger armed every ${autoIntervalSec >= 3600 ? `${autoIntervalSec / 3600}h` : `${autoIntervalSec}s`}`
            : 'Auto-trigger paused',
        );
        await loadBackendStatus(false);
      }
    } finally {
      setRefreshing(false);
    }
  };

  const formatCountdown = (isoDate: string): string => {
    const diffSec = Math.max(0, Math.round((Date.parse(isoDate) - nowMs) / 1000));
    if (diffSec < 60) return `${diffSec}s`;
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ${diffSec % 60}s`;
    return `${Math.floor(diffSec / 3600)}h ${Math.floor((diffSec % 3600) / 60)}m`;
  };

  const handleCopyEmbed = async () => {
    try {
      await navigator.clipboard.writeText(EMBED_SNIPPET);
      setCopiedEmbed(true);
      window.setTimeout(() => setCopiedEmbed(false), 2000);
    } catch {
      setCopiedEmbed(false);
    }
  };

  return (
    <div
      className="ops-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ops-modal-title"
      onClick={onClose}
    >
      <div className="ops-modal" onClick={(e) => e.stopPropagation()}>
        <header className="ops-modal__header">
          <div className="ops-modal__title-wrap">
            <ShieldCheck size={18} strokeWidth={2.2} aria-hidden="true" />
            <h2 id="ops-modal-title" className="ops-modal__title">
              AU Compass — Trusted Sources &amp; System Control
            </h2>
          </div>
          <button
            type="button"
            className="ops-modal__close"
            aria-label="Close modal"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>

        <div className="ops-modal__tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'sources'}
            className={`ops-modal__tab${activeTab === 'sources' ? ' ops-modal__tab--active' : ''}`}
            onClick={() => setActiveTab('sources')}
          >
            Trusted AU Bank Sources
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ops'}
            className={`ops-modal__tab${activeTab === 'ops' ? ' ops-modal__tab--active' : ''}`}
            onClick={() => setActiveTab('ops')}
          >
            Crawl &amp; Observability
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'embed'}
            className={`ops-modal__tab${activeTab === 'embed' ? ' ops-modal__tab--active' : ''}`}
            onClick={() => setActiveTab('embed')}
          >
            Embed Widget
          </button>
        </div>

        <div className="ops-modal__body">
          {activeTab === 'sources' ? (
            <div className="ops-modal__sources">
              <p className="ops-modal__intro">
                AU Compass only indexes and cites approved public pages from{' '}
                <a
                  href="https://www.au.bank.in"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  https://www.au.bank.in
                </a>
                . Browse the verified source directory below:
              </p>
              {CONTENT_GROUPS.map((group) => {
                const entries = TRUSTED_AU_BANK_SOURCES.filter(
                  (s) => s.group === group,
                );
                return (
                  <section key={group} className="ops-modal__group">
                    <h3 className="ops-modal__group-title">{group}</h3>
                    <div className="ops-modal__source-grid">
                      {entries.map((entry) => (
                        <a
                          key={entry.id}
                          href={entry.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ops-modal__source-card"
                        >
                          <div className="ops-modal__source-head">
                            <strong>{entry.title}</strong>
                            <ExternalLink size={13} aria-hidden="true" />
                          </div>
                          <span className="ops-modal__source-url">{entry.url}</span>
                          <span className="ops-modal__source-desc">
                            {entry.description}
                          </span>
                        </a>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          ) : null}

          {activeTab === 'ops' ? (
            <div className="ops-modal__ops">
              <div className="ops-modal__status-row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
                <label
                  htmlFor="ops-admin-token"
                  style={{ fontSize: '0.78rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                >
                  <span>Admin Token:</span>
                  <input
                    id="ops-admin-token"
                    type="password"
                    value={adminToken}
                    onChange={(e) => handleAdminTokenChange(e.target.value)}
                    placeholder="Enter X-Admin-Token for mutations"
                    className="ops-modal__select"
                    style={{ minWidth: '220px' }}
                    autoComplete="off"
                  />
                </label>
                <button
                  type="button"
                  className="ops-modal__refresh-btn"
                  onClick={() => void loadBackendStatus(true)}
                >
                  <span>Connect / Reload</span>
                </button>
              </div>
              {actionError ? (
                <p className="ops-modal__intro" style={{ color: '#b91c1c', marginBottom: '0.5rem' }}>
                  {actionError}
                </p>
              ) : null}
              <div className="ops-modal__status-row">
                <span
                  className={`ops-modal__pill${backendOnline ? ' ops-modal__pill--ok' : ''}`}
                >
                  <Database size={13} aria-hidden="true" />
                  {backendOnline
                    ? `AU Compass Backend Online (${metrics?.environment ?? 'local'} · ${metrics?.llm_provider ?? 'local_grounded'})`
                    : `AU Compass Backend Offline (${getApiBaseUrl()}) — Running in Client Fallback Mode`}
                </span>
                {backendOnline ? (
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="ops-modal__refresh-btn"
                      disabled={refreshing}
                      onClick={() => void handleManualRefresh('seed_snapshot')}
                    >
                      <RefreshCw size={13} aria-hidden="true" />
                      <span>{refreshing ? 'Refreshing...' : 'Refresh Seed'}</span>
                    </button>
                    <button
                      type="button"
                      className="ops-modal__refresh-btn"
                      disabled={refreshing}
                      onClick={() => void handleManualRefresh('live_sitemap')}
                    >
                      <RefreshCw size={13} aria-hidden="true" />
                      <span>{refreshing ? 'Crawling...' : 'Crawl Live Sitemap'}</span>
                    </button>
                  </div>
                ) : null}
              </div>

              {backendOnline && crawlStatus && metrics ? (
                <div className="ops-modal__kpi-grid">
                  <div className="ops-modal__kpi">
                    <span className="ops-modal__kpi-label">Crawl / Indexing</span>
                    <strong>
                      {crawlStatus.crawl_status ?? crawlStatus.status} / {crawlStatus.indexing_status ?? 'INDEXED'}
                    </strong>
                  </div>
                  <div className="ops-modal__kpi">
                    <span className="ops-modal__kpi-label">Discovered / Indexed (%)</span>
                    <strong>
                      {crawlStatus.urls_discovered ?? crawlStatus.urls_indexed} / {crawlStatus.urls_indexed} (
                      {Math.round(
                        ((crawlStatus.urls_indexed || 0) /
                          Math.max(1, crawlStatus.urls_discovered ?? crawlStatus.urls_indexed)) *
                          100,
                      )}
                      %)
                    </strong>
                  </div>
                  <div className="ops-modal__kpi">
                    <span className="ops-modal__kpi-label">Skipped / Dupes / Stale</span>
                    <strong>
                      {crawlStatus.urls_skipped_excluded ?? 0} / {crawlStatus.duplicates_collapsed ?? 0} / {crawlStatus.stale_documents}
                    </strong>
                  </div>
                  <div className="ops-modal__kpi">
                    <span className="ops-modal__kpi-label">Active Conflicts</span>
                    <strong>{crawlStatus.unresolved_conflicts}</strong>
                  </div>
                  <div className="ops-modal__kpi">
                    <span className="ops-modal__kpi-label">p50 / p95 / p99 (Local)</span>
                    <strong>
                      {metrics.telemetry.p50_latency_ms} / {metrics.telemetry.p95_latency_ms} / {metrics.telemetry.p99_latency_ms ?? metrics.telemetry.p95_latency_ms}ms
                    </strong>
                  </div>
                  <div className="ops-modal__kpi">
                    <span className="ops-modal__kpi-label">Avg Marginal Cost</span>
                    <strong>
                      ${metrics.telemetry.avg_cost_per_interaction_usd.toFixed(6)}
                    </strong>
                  </div>
                  <div className="ops-modal__kpi">
                    <span className="ops-modal__kpi-label">Guardrail Blocks</span>
                    <strong>{metrics.telemetry.guardrail_blocks}</strong>
                  </div>
                  <div className="ops-modal__kpi">
                    <span className="ops-modal__kpi-label">Facts (Path B) · Jobs</span>
                    <strong>{factsCount} · {crawlJobs.length}</strong>
                  </div>
                </div>
              ) : (
                <p className="ops-modal__intro">
                  Start the backend (`uvicorn app.main:app --port 8000` or `docker compose up`) to
                  inspect live crawl runs, trigger manual 24h sitemap refreshes, and monitor real-time
                  latency &amp; cost-per-interaction metrics.
                </p>
              )}

              {backendOnline && crawlStatus ? (
                <div className="ops-modal__section">
                  <div className="ops-modal__status-row">
                    <h3 className="ops-modal__group-title">
                      Auto-Trigger Scheduler (Fixed Interval)
                    </h3>
                    <span className="ops-modal__source-desc">
                      {crawlStatus.auto_refresh_enabled !== false
                        ? `Next auto-trigger in ${formatCountdown(crawlStatus.next_scheduled_refresh)} (Job: ${crawlStatus.job_id})`
                        : 'Auto-trigger paused'}
                    </span>
                  </div>
                  <div className="ops-modal__schedule-bar">
                    <label className="ops-modal__toggle" htmlFor="ops-auto-toggle">
                      <input
                        id="ops-auto-toggle"
                        name="autoRefreshEnabled"
                        type="checkbox"
                        checked={autoEnabled}
                        onChange={(e) => setAutoEnabled(e.target.checked)}
                      />
                      <span>Enable fixed-interval auto-trigger</span>
                    </label>
                    <select
                      id="ops-auto-interval"
                      name="autoRefreshInterval"
                      aria-label="Auto-trigger interval"
                      className="ops-modal__select"
                      value={autoIntervalSec}
                      onChange={(e) => setAutoIntervalSec(Number(e.target.value))}
                    >
                      <option value={30}>Every 30 seconds (Live Demo)</option>
                      <option value={60}>Every 1 minute</option>
                      <option value={300}>Every 5 minutes</option>
                      <option value={3600}>Every 1 hour</option>
                      <option value={21600}>Every 6 hours</option>
                      <option value={86400}>Every 24 hours (Default)</option>
                    </select>
                    <select
                      id="ops-auto-mode"
                      name="autoRefreshMode"
                      aria-label="Auto-trigger crawl mode"
                      className="ops-modal__select"
                      value={autoMode}
                      onChange={(e) =>
                        setAutoMode(e.target.value === 'live_sitemap' ? 'live_sitemap' : 'seed_snapshot')
                      }
                    >
                      <option value="seed_snapshot">Seed Snapshot</option>
                      <option value="live_sitemap">Live Sitemap</option>
                    </select>
                    <button
                      type="button"
                      className="ops-modal__refresh-btn"
                      disabled={refreshing}
                      onClick={() => void handleSaveSchedule()}
                    >
                      Apply Auto-Trigger
                    </button>
                  </div>
                  {scheduleSavedMsg ? (
                    <span className="ops-modal__source-url" role="status">
                      {scheduleSavedMsg}
                    </span>
                  ) : null}
                </div>
              ) : null}

              {backendOnline && crawlJobs.length > 0 ? (
                <div className="ops-modal__section">
                  <h3 className="ops-modal__group-title">
                    Recent Crawl Job History (Local Store · {crawlJobs.length})
                  </h3>
                  <ul className="ops-modal__conflict-list">
                    {crawlJobs.map((job, idx) => (
                      <li key={`${job.job_id}-${idx}`} className="ops-modal__conflict-item">
                        <strong>
                          {job.job_id} · {job.trigger}
                        </strong>
                        <span>
                          Crawl: {job.crawl_status ?? job.status} · Index: {job.indexing_status ?? 'INDEXED'} · Indexed: {job.urls_indexed}
                          {typeof job.duration_ms === 'number' ? ` · ${job.duration_ms}ms` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {backendOnline && evalSummary ? (
                <div className="ops-modal__section">
                  <h3 className="ops-modal__group-title">
                    {evalSummary.sample_size >= 300
                      ? `Full Evaluation Benchmark (${evalSummary.sample_size} cases)`
                      : `Pilot Evaluation Benchmark (${evalSummary.sample_size} cases · Target: 300)`}
                  </h3>
                  <div className="ops-modal__kpi-grid">
                    <div className="ops-modal__kpi">
                      <span className="ops-modal__kpi-label">Decision Accuracy</span>
                      <strong>{(evalSummary.decision_accuracy * 100).toFixed(1)}%</strong>
                    </div>
                    <div className="ops-modal__kpi">
                      <span className="ops-modal__kpi-label">Grounded / Hallucination</span>
                      <strong>
                        {(evalSummary.grounded_rate * 100).toFixed(1)}% /{' '}
                        {(evalSummary.hallucination_rate * 100).toFixed(1)}%
                      </strong>
                    </div>
                    <div className="ops-modal__kpi">
                      <span className="ops-modal__kpi-label">Retrieval Recall@5</span>
                      <strong>{(evalSummary.recall_at_5 * 100).toFixed(1)}%</strong>
                    </div>
                  </div>
                </div>
              ) : null}

              {backendOnline && adminDocs.length > 0 ? (
                <div className="ops-modal__section">
                  <div className="ops-modal__status-row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
                    <h3 className="ops-modal__group-title" style={{ margin: 0 }}>
                      Indexed Documents &amp; Version History ({adminDocs.length})
                    </h3>
                    <input
                      type="search"
                      value={docSearch}
                      onChange={(e) => setDocSearch(e.target.value)}
                      placeholder="Filter by title, URL, or doc ID..."
                      aria-label="Filter indexed documents"
                      className="ops-modal__select"
                      style={{ minWidth: '210px' }}
                    />
                  </div>
                  <ul className="ops-modal__conflict-list">
                    {adminDocs
                      .filter((d) => {
                        const q = docSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          d.title.toLowerCase().includes(q) ||
                          d.canonical_url.toLowerCase().includes(q) ||
                          d.doc_id.toLowerCase().includes(q)
                        );
                      })
                      .slice(0, 12)
                      .map((doc) => (
                        <li key={`${doc.doc_id}-${doc.version}`} className="ops-modal__conflict-item">
                          <strong>
                            {doc.title} (v{doc.version} · {doc.status})
                          </strong>
                          <span>
                            {doc.canonical_url} · Effective: {doc.effective_date}
                          </span>
                        </li>
                      ))}
                  </ul>
                </div>
              ) : null}

              {backendOnline && auditLogs.length > 0 ? (
                <div className="ops-modal__section">
                  <h3 className="ops-modal__group-title">
                    Admin Audit Trail ({auditLogs.length})
                  </h3>
                  <ul className="ops-modal__conflict-list">
                    {auditLogs.map((log) => (
                      <li key={log.id} className="ops-modal__conflict-item">
                        <strong>{log.action}</strong>
                        <span>
                          {log.details} · {new Date(log.timestamp).toLocaleString()}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {backendOnline && conflicts.length > 0 ? (
                <div className="ops-modal__section">
                  <h3 className="ops-modal__group-title">Active Source Conflicts (Never Blended)</h3>
                  <div className="ops-modal__conflict-list">
                    {conflicts.map((c) => (
                      <div key={c.conflict_id} className="ops-modal__conflict-item">
                        <strong>{c.metric_name}</strong> ({c.resolution_status})
                        <div className="ops-modal__source-desc">
                          {c.values.join('  vs  ')}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {backendOnline && adminConfig && adminConfig.history.length > 1 ? (
                <div className="ops-modal__section">
                  <h3 className="ops-modal__group-title">Configuration Control &amp; Rollback</h3>
                  <div className="ops-modal__status-row">
                    <span className="ops-modal__source-desc">
                      Active version: <strong>{adminConfig.active_config_version}</strong>
                    </span>
                    <button
                      type="button"
                      className="ops-modal__refresh-btn"
                      disabled={refreshing}
                      onClick={() => void handleConfigRollback(adminConfig.history[0].version)}
                    >
                      Rollback to {adminConfig.history[0].version}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {activeTab === 'embed' ? (
            <div className="ops-modal__embed">
              <p className="ops-modal__intro">
                Embed AU Compass into any AU Bank web page via the Shadow DOM Web Component
                (`widget/` package) using a lightweight script snippet or npm import:
              </p>
              <pre className="ops-modal__code">
                <code>{EMBED_SNIPPET}</code>
              </pre>
              <button
                type="button"
                className="ops-modal__refresh-btn"
                onClick={() => void handleCopyEmbed()}
              >
                {copiedEmbed ? <Check size={14} /> : <Copy size={14} />}
                <span>{copiedEmbed ? 'Copied Snippet' : 'Copy Embed Snippet'}</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
