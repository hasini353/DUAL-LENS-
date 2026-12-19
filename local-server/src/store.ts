import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sanitizeKnowledgeText } from './guardrails.js';
import { buildSeedConflicts, buildSeedDocuments, buildSeedFacts } from './seedKnowledge.js';
import type {
  AdminAuditEntry,
  CanonicalDocument,
  ConflictRecord,
  CrawlFailure,
  CrawlStatusResponse,
  DocumentTable,
  FeedbackEntry,
  PerUrlCrawlStatus,
  StructuredFact,
} from './types.js';

export interface SessionTurn {
  role: string;
  query: string;
  category: string;
  productTags: string[];
}

export interface SessionState {
  conversationId: string;
  lastCategory: string;
  lastProductTags: string[];
  lastTopicSummary: string;
  turns: SessionTurn[];
  expiresAt: number;
}

const EXCLUDED_PREFIXES = ['/login', '/netbanking', '/admin', '/wp-admin', '/api/'];
const EXCLUDED_EXTS = ['.jpg', '.jpeg', '.png', '.gif', '.svg', '.webp', '.css', '.js', '.zip'];

export function normalizeUrl(rawUrl: string): string {
  const u = new URL(rawUrl.trim());
  const cleanPath = u.pathname.replace(/\/+$/, '') || '/';
  return `${u.protocol.toLowerCase()}//${u.host.toLowerCase()}${cleanPath}`;
}

export function isApprovedUrl(rawUrl: string, allowedDomains: string[]): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    // Block literal private/link-local/loopback IPv4/IPv6 addresses unless explicitly allowlisted (e.g. local test)
    const isExplicitlyAllowed = allowedDomains.some((d) => host === d || host.endsWith(`.${d}`));
    if (!isExplicitlyAllowed) return false;
    if (
      !allowedDomains.includes(host) &&
      (/^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) ||
        host === 'localhost' ||
        host === '::1')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isExcludedUrl(rawUrl: string): boolean {
  try {
    const low = new URL(rawUrl).pathname.toLowerCase();
    return (
      EXCLUDED_PREFIXES.some((p) => low.startsWith(p)) ||
      EXCLUDED_EXTS.some((e) => low.endsWith(e))
    );
  } catch {
    return true;
  }
}

function extractTablesFromHtml(html: string): DocumentTable[] {
  const tables: DocumentTable[] = [];
  const tableMatches = html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi);
  for (const match of tableMatches) {
    const inner = match[1];
    const headers: string[] = [];
    for (const th of inner.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)) {
      headers.push(th[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    }
    const rows: string[][] = [];
    for (const tr of inner.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells: string[] = [];
      for (const td of tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)) {
        cells.push(td[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      }
      if (cells.length > 0) rows.push(cells);
    }
    if (headers.length > 0 || rows.length > 0) {
      tables.push({ caption: null, headers, rows });
    }
  }
  return tables;
}

function inferCategory(url: string, title: string): string {
  const combined = `${url} ${title}`.toLowerCase();
  if (combined.includes('service-fee') || combined.includes('charge') || combined.includes('tariff')) {
    return 'Service fees & charges';
  }
  if (combined.includes('notice') || combined.includes('regulatory-update')) {
    return 'Notice board & regulatory updates';
  }
  if (combined.includes('disclosure') || combined.includes('privacy') || combined.includes('policy')) {
    return 'Policies & disclosures';
  }
  if (combined.includes('contact') || combined.includes('complaint') || combined.includes('support') || combined.includes('faq')) {
    return 'FAQs & support';
  }
  return 'Product pages';
}

function parseSitemapXml(xmlText: string): { pageUrls: string[]; childSitemaps: string[] } {
  if (xmlText.length > 5_000_000 || /<!(?:DOCTYPE|ENTITY)\b/i.test(xmlText)) {
    throw new Error('Rejected unsafe or oversized sitemap XML payload.');
  }
  const pageUrls: string[] = [];
  const childSitemaps: string[] = [];
  const isIndex = /<(?:\w+:)?sitemapindex\b/i.test(xmlText);
  const locMatches = xmlText.matchAll(/<(?:\w+:)?loc[^>]*>([\s\S]*?)<\/(?:\w+:)?loc>/gi);
  for (const m of locMatches) {
    const loc = m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();
    if (!loc) continue;
    if (isIndex) {
      childSitemaps.push(loc);
    } else {
      pageUrls.push(loc);
    }
  }
  return { pageUrls, childSitemaps };
}

function stripHtml(html: string): {
  title: string;
  cleanText: string;
  tables: DocumentTable[];
  sectionHeadings: string[];
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : 'AU Bank Public Page';
  const sectionHeadings: string[] = [];
  for (const hm of html.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi)) {
    const hText = hm[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (hText && sectionHeadings.length < 12) sectionHeadings.push(hText);
  }
  const tables = extractTablesFromHtml(html);
  const noScripts = html
    .replace(/<(script|style|noscript|nav|footer|aside)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { title, cleanText: sanitizeKnowledgeText(noScripts), tables, sectionHeadings };
}

export class LocalKnowledgeAndSessionStore {
  private docs: CanonicalDocument[] = [];
  private facts: StructuredFact[] = [];
  private conflicts: ConflictRecord[] = [];
  private crawlJobs: CrawlStatusResponse[] = [];
  private auditLogs: AdminAuditEntry[] = [];
  private feedbackEntries: FeedbackEntry[] = [];
  private sessions = new Map<string, SessionState>();
  private lastCrawl!: CrawlStatusResponse;
  private autoRefreshEnabled = true;
  private autoRefreshIntervalSeconds: number;
  private autoRefreshMode: 'seed_snapshot' | 'live_sitemap' = 'seed_snapshot';

  private readonly docsFile: string;
  private readonly factsFile: string;
  private readonly conflictsFile: string;
  private readonly crawlJobsFile: string;
  private readonly crawlStateFile: string;
  private readonly auditLogsFile: string;
  private readonly feedbackFile: string;
  private readonly sessionsFile: string;
  private missedScheduledRunDetected = false;

  constructor(
    private readonly dataDir: string,
    private readonly sessionTtlSeconds: number,
    private readonly crawlIntervalHours: number,
  ) {
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.docsFile = path.join(this.dataDir, 'canonical_documents.json');
    this.factsFile = path.join(this.dataDir, 'structured_facts.json');
    this.conflictsFile = path.join(this.dataDir, 'conflicts.json');
    this.crawlJobsFile = path.join(this.dataDir, 'crawl_jobs.json');
    this.crawlStateFile = path.join(this.dataDir, 'crawl_state.json');
    this.auditLogsFile = path.join(this.dataDir, 'audit_logs.json');
    this.feedbackFile = path.join(this.dataDir, 'feedback.json');
    this.sessionsFile = path.join(this.dataDir, 'sessions.json');

    this.loadOrSeed();
    this.autoRefreshIntervalSeconds = Math.max(60, this.crawlIntervalHours * 3600);
    const now = new Date();
    let restored = false;
    if (fs.existsSync(this.crawlStateFile)) {
      try {
        const saved = JSON.parse(fs.readFileSync(this.crawlStateFile, 'utf8')) as {
          lastCrawl?: CrawlStatusResponse;
          autoRefreshEnabled?: boolean;
          autoRefreshIntervalSeconds?: number;
          autoRefreshMode?: 'seed_snapshot' | 'live_sitemap';
        };
        if (saved.lastCrawl && saved.lastCrawl.job_id) {
          this.lastCrawl = saved.lastCrawl;
          this.autoRefreshEnabled = saved.autoRefreshEnabled ?? true;
          this.autoRefreshIntervalSeconds = saved.autoRefreshIntervalSeconds ?? this.autoRefreshIntervalSeconds;
          this.autoRefreshMode = saved.autoRefreshMode ?? 'seed_snapshot';
          const nextDueMs = Date.parse(saved.lastCrawl.next_scheduled_refresh ?? '');
          if (Number.isFinite(nextDueMs) && nextDueMs < now.getTime()) {
            this.missedScheduledRunDetected = true;
            this.recordAuditLog(
              'missed_scheduled_refresh_detected',
              'scheduler',
              `Process restarted past scheduled refresh (${saved.lastCrawl.next_scheduled_refresh}); state preserved without silent reset.`,
            );
          }
          restored = true;
        }
      } catch {
        // Fallback to initial seed state if state file is corrupted
      }
    }

    if (!restored) {
      const next = new Date(now.getTime() + this.autoRefreshIntervalSeconds * 1000);
      this.lastCrawl = {
        job_id: `seed-init-${now.getTime().toString(36)}`,
        status: 'COMPLETED',
        crawl_status: 'COMPLETED',
        indexing_status: 'INDEXED',
        trigger: 'startup_seed',
        started_at: now.toISOString(),
        finished_at: now.toISOString(),
        duration_ms: 0,
        last_successful_update: now.toISOString(),
        next_scheduled_refresh: next.toISOString(),
        urls_discovered: this.listDocuments(false).length,
        urls_indexed: this.listDocuments(false).length,
        urls_skipped_excluded: 0,
        redirects_resolved: 0,
        duplicates_collapsed: 0,
        stale_documents: this.countStaleDocuments(),
        unresolved_conflicts: this.conflicts.length,
        retry_count: 0,
        per_url_status: [],
        failures: [],
      };
      this.recordCrawlJob(this.lastCrawl);
    }
    this.saveCrawlState();
  }

  private saveCrawlState(): void {
    this.writeAtomic(
      this.crawlStateFile,
      JSON.stringify(
        {
          lastCrawl: this.lastCrawl,
          autoRefreshEnabled: this.autoRefreshEnabled,
          autoRefreshIntervalSeconds: this.autoRefreshIntervalSeconds,
          autoRefreshMode: this.autoRefreshMode,
          missedScheduledRunDetected: this.missedScheduledRunDetected,
        },
        null,
        2,
      ),
    );
  }

  private loadOrSeed(): void {
    const seedDocs = buildSeedDocuments();
    if (fs.existsSync(this.docsFile)) {
      this.docs = JSON.parse(fs.readFileSync(this.docsFile, 'utf8')) as CanonicalDocument[];
      const existingIds = new Set(this.docs.map((d) => d.doc_id));
      for (const sd of seedDocs) {
        if (!existingIds.has(sd.doc_id)) {
          this.docs.push(sd);
        }
      }
    } else {
      this.docs = seedDocs;
    }

    const seedFacts = buildSeedFacts();
    if (fs.existsSync(this.factsFile)) {
      this.facts = JSON.parse(fs.readFileSync(this.factsFile, 'utf8')) as StructuredFact[];
      const existingFactIds = new Set(this.facts.map((f) => f.fact_id));
      for (const sf of seedFacts) {
        if (!existingFactIds.has(sf.fact_id)) {
          this.facts.push(sf);
        }
      }
    } else {
      this.facts = seedFacts;
    }

    if (fs.existsSync(this.conflictsFile)) {
      this.conflicts = JSON.parse(fs.readFileSync(this.conflictsFile, 'utf8')) as ConflictRecord[];
    } else {
      this.conflicts = buildSeedConflicts();
    }

    if (fs.existsSync(this.crawlJobsFile)) {
      this.crawlJobs = JSON.parse(fs.readFileSync(this.crawlJobsFile, 'utf8')) as CrawlStatusResponse[];
    }
    if (fs.existsSync(this.auditLogsFile)) {
      this.auditLogs = JSON.parse(fs.readFileSync(this.auditLogsFile, 'utf8')) as AdminAuditEntry[];
    }
    if (fs.existsSync(this.feedbackFile)) {
      this.feedbackEntries = JSON.parse(fs.readFileSync(this.feedbackFile, 'utf8')) as FeedbackEntry[];
    }

    if (fs.existsSync(this.sessionsFile)) {
      const arr = JSON.parse(fs.readFileSync(this.sessionsFile, 'utf8')) as SessionState[];
      const nowSec = Math.floor(Date.now() / 1000);
      for (const s of arr) {
        if (s.expiresAt >= nowSec) {
          this.sessions.set(s.conversationId, s);
        }
      }
    }
    this.persist();
  }

  private recordCrawlJob(job: CrawlStatusResponse): void {
    this.crawlJobs.unshift(job);
    this.crawlJobs = this.crawlJobs.slice(0, 50);
    this.writeAtomic(this.crawlJobsFile, JSON.stringify(this.crawlJobs, null, 2));
    this.saveCrawlState();
  }

  listCrawlJobs(): CrawlStatusResponse[] {
    return [...this.crawlJobs];
  }

  recordAuditLog(action: string, actor: string, details: string): void {
    this.auditLogs.unshift({
      id: `audit-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      action,
      actor,
      details,
    });
    this.auditLogs = this.auditLogs.slice(0, 200);
    this.writeAtomic(this.auditLogsFile, JSON.stringify(this.auditLogs, null, 2));
  }

  listAuditLogs(): AdminAuditEntry[] {
    return [...this.auditLogs];
  }

  recordFeedback(conversationId: string, rating: 'helpful' | 'not_helpful', comment?: string): FeedbackEntry {
    const entry: FeedbackEntry = {
      id: `fb-${crypto.randomUUID().slice(0, 8)}`,
      conversation_id: conversationId.slice(0, 128),
      rating,
      comment: comment ? comment.slice(0, 500) : undefined,
      timestamp: new Date().toISOString(),
    };
    this.feedbackEntries.unshift(entry);
    this.feedbackEntries = this.feedbackEntries.slice(0, 500);
    this.writeAtomic(this.feedbackFile, JSON.stringify(this.feedbackEntries, null, 2));
    return entry;
  }

  listFeedback(): FeedbackEntry[] {
    return [...this.feedbackEntries];
  }

  private writeAtomic(filePath: string, content: string): void {
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, content, 'utf8');
    fs.renameSync(tmpPath, filePath);
  }

  private persist(): void {
    this.writeAtomic(this.docsFile, JSON.stringify(this.docs, null, 2));
    this.writeAtomic(this.factsFile, JSON.stringify(this.facts, null, 2));
    this.writeAtomic(this.conflictsFile, JSON.stringify(this.conflicts, null, 2));
    this.writeAtomic(this.sessionsFile, JSON.stringify([...this.sessions.values()], null, 2));
  }

  private extractAndDetectConflicts(doc: CanonicalDocument): void {
    const slug = doc.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'au-product';

    for (const tbl of doc.tables) {
      for (const row of tbl.rows) {
        if (row.length < 2) continue;
        const metricName = row[0].trim();
        const metricValue = row[1].trim();
        if (!metricName || !metricValue) continue;
        const factId = `ext-${crypto.createHash('md5').update(`${doc.canonical_url}::${metricName}`).digest('hex').slice(0, 10)}`;
        const isCurrencyInr = metricValue.includes('₹');
        const hasValidDate = /^\d{4}-\d{2}-\d{2}/.test(doc.effective_date);
        const candidate: StructuredFact = {
          fact_id: factId,
          product_slug: slug,
          product_name: doc.title,
          category: doc.category,
          fact_type: metricName.toLowerCase().includes('fee') || metricName.toLowerCase().includes('charge') ? 'fee' : 'eligibility',
          metric_name: metricName,
          metric_value: metricValue,
          unit: isCurrencyInr ? 'INR' : 'policy',
          currency: isCurrencyInr ? 'INR' : null,
          conditions: row[2] ?? `Extracted from ${doc.title}`,
          publication_date: doc.published_at,
          effective_date: doc.effective_date,
          effective_end_date: doc.effective_end_date ?? null,
          source_doc_id: doc.doc_id,
          source_url: doc.canonical_url,
          source_section: doc.section_headings?.[0] ?? doc.category,
          doc_version: doc.version,
          status: 'CURRENT',
          validation_status: hasValidDate && metricValue.length <= 400 ? 'VALIDATED' : 'PENDING_VALIDATION',
          extracted_at: new Date().toISOString(),
          reviewer_metadata: 'automated_table_extractor_v2',
        };

        if (candidate.validation_status !== 'VALIDATED') {
          continue;
        }

        const existingIdx = this.facts.findIndex((f) => f.fact_id === factId);
        if (existingIdx >= 0) {
          this.facts[existingIdx] = candidate;
        } else {
          this.facts.push(candidate);
        }

        // Dynamic active-source conflict detection across distinct canonical URLs
        const competing = this.facts.filter(
          (f) =>
            f.status === 'CURRENT' &&
            f.source_url !== doc.canonical_url &&
            f.metric_name.toLowerCase() === metricName.toLowerCase() &&
            f.metric_value.toLowerCase() !== metricValue.toLowerCase(),
        );
        for (const other of competing) {
          const conflictId = `conflict-${crypto.createHash('md5').update([metricName.toLowerCase(), doc.canonical_url, other.source_url].sort().join('|')).digest('hex').slice(0, 10)}`;
          if (!this.conflicts.some((c) => c.conflict_id === conflictId)) {
            this.conflicts.push({
              conflict_id: conflictId,
              product_slug: slug,
              metric_name: metricName,
              values: [other.metric_value, metricValue],
              source_urls: [other.source_url, doc.canonical_url],
              detected_at: new Date().toISOString(),
              resolution_status: 'UNRESOLVED',
            });
          }
        }
      }
    }
  }

  upsertDocument(incoming: CanonicalDocument): 'created' | 'unchanged' | 'updated_version' {
    const sameUrl = this.docs.filter((d) => d.canonical_url === incoming.canonical_url);
    if (sameUrl.length === 0) {
      this.docs.push(incoming);
      this.extractAndDetectConflicts(incoming);
      this.persist();
      return 'created';
    }
    const latest = sameUrl.reduce((a, b) => (a.version >= b.version ? a : b));
    if (latest.content_hash === incoming.content_hash) {
      latest.crawled_at = incoming.crawled_at;
      this.persist();
      return 'unchanged';
    }
    for (const d of sameUrl) {
      if (d.status === 'CURRENT') {
        d.status = 'SUPERSEDED';
        d.effective_end_date = incoming.effective_date;
      }
    }
    const nextDoc: CanonicalDocument = {
      ...incoming,
      version: latest.version + 1,
      previous_version: latest.version,
      doc_id: `${incoming.doc_id}-v${latest.version + 1}`,
      status: 'CURRENT',
      indexing_status: 'INDEXED',
    };
    this.docs.push(nextDoc);
    this.extractAndDetectConflicts(nextDoc);
    this.persist();
    return 'updated_version';
  }

  listDocuments(includeSuperseded = false, requestedDate?: string | null): CanonicalDocument[] {
    if (requestedDate) {
      const byUrl = new Map<string, CanonicalDocument[]>();
      for (const doc of this.docs) {
        const list = byUrl.get(doc.canonical_url) ?? [];
        list.push(doc);
        byUrl.set(doc.canonical_url, list);
      }
      const selected: CanonicalDocument[] = [];
      for (const group of byUrl.values()) {
        const eligible = group
          .filter((d) => d.effective_date <= requestedDate)
          .sort(
            (a, b) =>
              b.effective_date.localeCompare(a.effective_date) || b.version - a.version,
          );
        if (eligible.length > 0) {
          selected.push(eligible[0]);
        } else {
          const cur = group.find((d) => d.status === 'CURRENT');
          if (cur) selected.push(cur);
        }
      }
      return selected;
    }
    return includeSuperseded ? [...this.docs] : this.docs.filter((d) => d.status === 'CURRENT');
  }

  listFacts(): StructuredFact[] {
    return [...this.facts];
  }

  listConflicts(): ConflictRecord[] {
    return [...this.conflicts];
  }

  countStaleDocuments(): number {
    const cutoff = Date.now() - this.crawlIntervalHours * 3600_000;
    let stale = 0;
    for (const doc of this.docs) {
      if (doc.status !== 'CURRENT') continue;
      const ms = Date.parse(doc.crawled_at);
      if (Number.isNaN(ms) || ms < cutoff) stale += 1;
    }
    return stale;
  }

  getCrawlStatus(): CrawlStatusResponse {
    return {
      ...this.lastCrawl,
      stale_documents: this.countStaleDocuments(),
      unresolved_conflicts: this.conflicts.length,
      auto_refresh_enabled: this.autoRefreshEnabled,
      auto_refresh_interval_seconds: this.autoRefreshIntervalSeconds,
      auto_refresh_mode: this.autoRefreshMode,
    };
  }

  hasMissedScheduledRun(): boolean {
    return this.missedScheduledRunDetected;
  }

  setAutoRefreshSchedule(
    enabled: boolean,
    intervalSeconds: number,
    mode: 'seed_snapshot' | 'live_sitemap' = 'seed_snapshot',
  ): CrawlStatusResponse {
    const clamped = Math.min(604800, Math.max(10, Math.round(intervalSeconds)));
    this.autoRefreshEnabled = enabled;
    this.autoRefreshIntervalSeconds = clamped;
    this.autoRefreshMode = mode;
    this.lastCrawl = {
      ...this.lastCrawl,
      next_scheduled_refresh: new Date(Date.now() + clamped * 1000).toISOString(),
    };
    this.saveCrawlState();
    return this.getCrawlStatus();
  }

  refresh(options: {
    mode: 'seed_snapshot' | 'local_snapshot_dir';
    trigger: 'admin_manual' | 'scheduled_24h';
    snapshotDir?: string;
    snapshotRootDir?: string;
    maxUrls?: number;
  }): CrawlStatusResponse {
    const started = new Date();
    const jobId = `crawl-${crypto.randomBytes(4).toString('hex')}`;

    if (options.mode === 'seed_snapshot') {
      const seedDocs = buildSeedDocuments();
      for (const doc of seedDocs) {
        this.upsertDocument(doc);
      }
      const finished = new Date();
      this.lastCrawl = {
        job_id: jobId,
        status: 'COMPLETED',
        crawl_status: 'COMPLETED',
        indexing_status: 'INDEXED',
        trigger: options.trigger,
        started_at: started.toISOString(),
        finished_at: finished.toISOString(),
        duration_ms: finished.getTime() - started.getTime(),
        last_successful_update: finished.toISOString(),
        next_scheduled_refresh: new Date(
          finished.getTime() + this.autoRefreshIntervalSeconds * 1000,
        ).toISOString(),
        urls_discovered: seedDocs.length,
        urls_indexed: seedDocs.length,
        urls_skipped_excluded: 0,
        redirects_resolved: 0,
        duplicates_collapsed: 0,
        stale_documents: this.countStaleDocuments(),
        unresolved_conflicts: this.conflicts.length,
        retry_count: 0,
        failures: [],
      };
      this.recordCrawlJob(this.lastCrawl);
      return this.getCrawlStatus();
    }

    if (!options.snapshotDir) {
      throw new Error('Snapshot directory is required for local_snapshot_dir mode.');
    }
    if (/(^|[\\/])\.\.([\\/]|$)/.test(options.snapshotDir)) {
      throw new Error('Snapshot directory cannot contain parent directory traversal segments.');
    }
    const resolvedSnap = path.resolve(options.snapshotDir);
    if (options.snapshotRootDir) {
      const resolvedRoot = path.resolve(options.snapshotRootDir);
      const relCheck = path.relative(resolvedRoot, resolvedSnap);
      if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
        throw new Error('Snapshot directory must reside within configured snapshotRootDir.');
      }
    }
    if (!fs.existsSync(resolvedSnap)) {
      throw new Error(`Snapshot directory does not exist: ${resolvedSnap}`);
    }

    const htmlFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(html?|txt)$/i.test(entry.name)) htmlFiles.push(full);
      }
    };
    walk(resolvedSnap);

    const capped = htmlFiles.slice(0, options.maxUrls ?? 5000);
    const seenHashes = new Set<string>();
    const failures: CrawlFailure[] = [];
    let indexed = 0;
    let duplicates = 0;

    for (const filePath of capped) {
      const rel = path.relative(resolvedSnap, filePath).replaceAll('\\', '/');
      const syntheticUrl = `https://www.au.bank.in/${rel}`;
      try {
        const raw = fs.readFileSync(filePath, 'utf8');
        const { title, cleanText, tables } = stripHtml(raw);
        if (cleanText.length < 20) continue;
        const hash = crypto.createHash('sha256').update(cleanText, 'utf8').digest('hex');
        if (seenHashes.has(hash)) {
          duplicates += 1;
          continue;
        }
        seenHashes.add(hash);
        const today = new Date().toISOString().slice(0, 10);
        this.upsertDocument({
          doc_id: `snap-${crypto.createHash('md5').update(syntheticUrl).digest('hex').slice(0, 10)}`,
          url: syntheticUrl,
          canonical_url: syntheticUrl,
          title,
          category: inferCategory(syntheticUrl, title),
          content_type: 'html',
          language: 'EN',
          published_at: today,
          effective_date: today,
          crawled_at: new Date().toISOString(),
          content_hash: hash,
          version: 1,
          status: 'CURRENT',
          clean_text: cleanText.slice(0, 12000),
          tables,
          product_tags: [],
        });
        indexed += 1;
      } catch (err) {
        failures.push({
          url: syntheticUrl,
          error: err instanceof Error ? err.message : String(err),
          timestamp: new Date().toISOString(),
        });
      }
    }

    const finished = new Date();
    this.lastCrawl = {
      job_id: jobId,
      status: failures.length > 0 ? (indexed > 0 ? 'COMPLETED_WITH_ERRORS' : 'FAILED') : 'COMPLETED',
      crawl_status: failures.length > 0 ? (indexed > 0 ? 'PARTIAL_FAILURE' : 'FAILED') : 'COMPLETED',
      indexing_status: indexed > 0 ? 'INDEXED' : failures.length > 0 ? 'FAILED' : 'INDEXED',
      trigger: options.trigger,
      started_at: started.toISOString(),
      finished_at: finished.toISOString(),
      duration_ms: finished.getTime() - started.getTime(),
      last_successful_update:
        indexed > 0 ? finished.toISOString() : this.lastCrawl.last_successful_update,
      next_scheduled_refresh: new Date(
        finished.getTime() + this.autoRefreshIntervalSeconds * 1000,
      ).toISOString(),
      urls_discovered: capped.length,
      urls_indexed: indexed,
      urls_skipped_excluded: 0,
      redirects_resolved: 0,
      duplicates_collapsed: duplicates,
      stale_documents: this.countStaleDocuments(),
      unresolved_conflicts: this.conflicts.length,
      retry_count: 0,
      failures,
    };
    this.recordCrawlJob(this.lastCrawl);
    return this.getCrawlStatus();
  }

  async refreshLiveSitemap(options: {
    trigger: 'admin_manual' | 'scheduled_24h';
    allowedDomains: string[];
    sitemapUrl?: string;
    maxUrls?: number;
  }): Promise<CrawlStatusResponse> {
    const started = new Date();
    const jobId = `crawl-${crypto.randomBytes(4).toString('hex')}`;
    const targetSitemap = options.sitemapUrl?.trim() || 'https://www.au.bank.in/sitemap.xml';
    const maxUrls = Math.min(Math.max(1, options.maxUrls ?? 500), 5000);

    if (!isApprovedUrl(targetSitemap, options.allowedDomains)) {
      throw new Error(`Sitemap URL host is not in allowed domains: ${targetSitemap}`);
    }

    const discoveredUrls: string[] = [];
    const failures: CrawlFailure[] = [];
    let skippedExcluded = 0;
    let redirectsResolved = 0;
    let duplicatesCollapsed = 0;
    let indexed = 0;

    const fetchText = async (targetUrl: string): Promise<{ finalUrl: string; text: string; contentType: string }> => {
      let currentUrl = targetUrl;
      for (let hop = 0; hop <= 3; hop += 1) {
        if (!isApprovedUrl(currentUrl, options.allowedDomains)) {
          throw new Error(`Blocked unapproved URL or redirect target: ${currentUrl}`);
        }
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        try {
          const resp = await fetch(currentUrl, {
            redirect: 'manual',
            signal: controller.signal,
            headers: { 'User-Agent': 'AU-Compass-Crawler/1.0 (+https://www.au.bank.in)' },
          });
          if (resp.status >= 300 && resp.status < 400) {
            const loc = resp.headers.get('location');
            if (!loc) throw new Error(`Redirect (${resp.status}) missing Location header`);
            currentUrl = new URL(loc, currentUrl).toString();
            continue;
          }
          if (!resp.ok) {
            throw new Error(`HTTP ${resp.status}`);
          }
          const text = await resp.text();
          if (text.length > 5_000_000) {
            throw new Error('Response exceeded 5MB safety limit');
          }
          return {
            finalUrl: currentUrl,
            text,
            contentType: resp.headers.get('content-type') || '',
          };
        } finally {
          clearTimeout(timeout);
        }
      }
      throw new Error('Exceeded maximum safe redirect hops');
    };

    try {
      const rootXml = await fetchText(targetSitemap);
      const { pageUrls, childSitemaps } = parseSitemapXml(rootXml.text);
      discoveredUrls.push(...pageUrls);

      for (const child of childSitemaps) {
        if (discoveredUrls.length >= maxUrls) break;
        if (!isApprovedUrl(child, options.allowedDomains)) continue;
        try {
          const childRes = await fetchText(child);
          const parsedChild = parseSitemapXml(childRes.text);
          discoveredUrls.push(...parsedChild.pageUrls);
        } catch (err) {
          failures.push({
            url: child,
            error: err instanceof Error ? err.message : String(err),
            timestamp: new Date().toISOString(),
          });
        }
      }
    } catch (err) {
      failures.push({
        url: targetSitemap,
        error: err instanceof Error ? err.message : String(err),
        timestamp: new Date().toISOString(),
      });
    }

    const seenNormalized = new Set<string>();
    const candidateUrls: string[] = [];
    for (const rawUrl of discoveredUrls.slice(0, maxUrls)) {
      if (!isApprovedUrl(rawUrl, options.allowedDomains) || isExcludedUrl(rawUrl)) {
        skippedExcluded += 1;
        continue;
      }
      const norm = normalizeUrl(rawUrl);
      if (seenNormalized.has(norm)) {
        duplicatesCollapsed += 1;
        continue;
      }
      seenNormalized.add(norm);
      candidateUrls.push(rawUrl);
    }

    const seenHashes = new Set<string>();
    const perUrlStatus: PerUrlCrawlStatus[] = [];
    let totalRetries = 0;
    const fetchWithRetry = async (u: string): Promise<{ finalUrl: string; text: string; contentType: string; retries: number }> => {
      try {
        const res = await fetchText(u);
        return { ...res, retries: 0 };
      } catch {
        totalRetries += 1;
        await new Promise((resolve) => setTimeout(resolve, 150));
        const res = await fetchText(u);
        return { ...res, retries: 1 };
      }
    };
    const concurrency = 8;
    for (let i = 0; i < candidateUrls.length; i += concurrency) {
      const batch = candidateUrls.slice(i, i + concurrency);
      const outcomes = await Promise.allSettled(batch.map((u) => fetchWithRetry(u).then((res) => ({ rawUrl: u, ...res }))));
      for (let idx = 0; idx < outcomes.length; idx += 1) {
        const outcome = outcomes[idx];
        const rawUrl = batch[idx];
        if (outcome.status === 'rejected') {
          const errMsg = outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
          failures.push({
            url: rawUrl,
            error: errMsg,
            timestamp: new Date().toISOString(),
          });
          perUrlStatus.push({ url: rawUrl, status: 'FAILED', retries: 1, error: errMsg });
          continue;
        }
        const { finalUrl, text, contentType, retries } = outcome.value;
        const normRaw = normalizeUrl(rawUrl);
        const normFinal = normalizeUrl(finalUrl);
        if (!isApprovedUrl(normFinal, options.allowedDomains)) {
          skippedExcluded += 1;
          perUrlStatus.push({ url: rawUrl, status: 'SKIPPED', retries });
          continue;
        }
        if (normFinal !== normRaw) {
          redirectsResolved += 1;
        }
        if (contentType.toLowerCase().includes('pdf') || normFinal.endsWith('.pdf')) {
          perUrlStatus.push({ url: normFinal, status: 'SKIPPED', retries, error: 'PDF parsing handled by Python backend' });
          continue;
        }
        const { title, cleanText, tables } = stripHtml(text);
        if (cleanText.length < 40) {
          perUrlStatus.push({ url: normFinal, status: 'SKIPPED', retries });
          continue;
        }
        const hash = crypto.createHash('sha256').update(cleanText, 'utf8').digest('hex');
        if (seenHashes.has(hash)) {
          duplicatesCollapsed += 1;
          perUrlStatus.push({ url: normFinal, status: 'DUPLICATE', retries });
          continue;
        }
        seenHashes.add(hash);
        const today = new Date().toISOString().slice(0, 10);
        this.upsertDocument({
          doc_id: `live-${crypto.createHash('md5').update(normFinal).digest('hex').slice(0, 10)}`,
          url: rawUrl,
          canonical_url: normFinal,
          title,
          category: inferCategory(normFinal, title),
          content_type: 'html',
          language: 'EN',
          published_at: today,
          effective_date: today,
          crawled_at: new Date().toISOString(),
          content_hash: hash,
          version: 1,
          status: 'CURRENT',
          clean_text: cleanText.slice(0, 12000),
          tables,
          product_tags: [],
        });
        perUrlStatus.push({ url: normFinal, status: 'INDEXED', retries, version: 1 });
        indexed += 1;
      }
    }

    const finished = new Date();
    const failedAll = failures.length > 0 && indexed === 0;
    this.lastCrawl = {
      job_id: jobId,
      status: failedAll ? 'FAILED' : failures.length > 0 ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED',
      crawl_status: failedAll ? 'FAILED' : failures.length > 0 ? 'PARTIAL_FAILURE' : 'COMPLETED',
      indexing_status: failedAll ? 'FAILED' : 'INDEXED',
      trigger: options.trigger,
      started_at: started.toISOString(),
      finished_at: finished.toISOString(),
      duration_ms: finished.getTime() - started.getTime(),
      last_successful_update:
        indexed > 0 ? finished.toISOString() : this.lastCrawl.last_successful_update,
      next_scheduled_refresh: new Date(
        finished.getTime() + this.autoRefreshIntervalSeconds * 1000,
      ).toISOString(),
      urls_discovered: discoveredUrls.length,
      urls_indexed: indexed,
      urls_skipped_excluded: skippedExcluded,
      redirects_resolved: redirectsResolved,
      duplicates_collapsed: duplicatesCollapsed,
      stale_documents: this.countStaleDocuments(),
      unresolved_conflicts: this.conflicts.length,
      retry_count: totalRetries,
      per_url_status: perUrlStatus.slice(0, 100),
      failures,
    };
    this.recordCrawlJob(this.lastCrawl);
    return this.getCrawlStatus();
  }

  getSession(conversationId: string): SessionState {
    const nowSec = Math.floor(Date.now() / 1000);
    for (const [id, s] of this.sessions.entries()) {
      if (s.expiresAt < nowSec) this.sessions.delete(id);
    }
    return (
      this.sessions.get(conversationId) ?? {
        conversationId,
        lastCategory: '',
        lastProductTags: [],
        lastTopicSummary: '',
        turns: [],
        expiresAt: nowSec + this.sessionTtlSeconds,
      }
    );
  }

  saveSession(state: SessionState): void {
    state.expiresAt = Math.floor(Date.now() / 1000) + this.sessionTtlSeconds;
    state.turns = state.turns.slice(-10);
    this.sessions.set(state.conversationId, state);
    this.persist();
  }

  deleteSession(conversationId: string): void {
    this.sessions.delete(conversationId);
    this.persist();
  }
}
