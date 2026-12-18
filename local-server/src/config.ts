import path from 'node:path';

export interface LocalServerConfig {
  port: number;
  appEnv: string;
  apiVersion: string;
  configVersion: string;
  llmProvider: 'auto' | 'local_grounded' | 'ollama';
  ollamaBaseUrl: string;
  ollamaModel: string;
  maxOutputTokens: number;
  maxContextPassages: number;
  rateLimitPerMinute: number;
  sessionTtlSeconds: number;
  crawlIntervalHours: number;
  minEvidenceScore: number;
  dataDir: string;
  snapshotRootDir: string;
  adminToken: string;
  corsOrigins: string[];
  allowedDomains: string[];
}

export function loadConfig(overrides: Partial<LocalServerConfig> = {}): LocalServerConfig {
  const defaultDataDir = path.resolve(process.cwd(), 'data');
  const defaultSnapshotRoot = path.resolve(process.cwd(), '..', 'sample-snapshot');
  const appEnv = process.env.APP_ENV ?? 'local';
  const rawAdminToken = process.env.ADMIN_API_TOKEN ?? (appEnv === 'local' ? 'local-admin-dev-token' : '');
  return {
    port: Number(process.env.PORT ?? 8000),
    appEnv,
    apiVersion: process.env.API_VERSION ?? 'v1',
    configVersion: process.env.CONFIG_VERSION ?? '2026.12.1',
    llmProvider:
      process.env.LLM_PROVIDER === 'local_grounded'
        ? 'local_grounded'
        : process.env.LLM_PROVIDER === 'ollama'
          ? 'ollama'
          : 'auto',
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434',
    ollamaModel: process.env.OLLAMA_MODEL ?? 'llama3.2:3b',
    maxOutputTokens: Number(process.env.MAX_OUTPUT_TOKENS ?? 512),
    maxContextPassages: Number(process.env.MAX_CONTEXT_PASSAGES ?? 5),
    rateLimitPerMinute: Number(process.env.RATE_LIMIT_PER_MINUTE ?? 120),
    sessionTtlSeconds: Number(process.env.SESSION_TTL_SECONDS ?? 1800),
    crawlIntervalHours: Number(process.env.CRAWL_INTERVAL_HOURS ?? 24),
    minEvidenceScore: Number(process.env.MIN_EVIDENCE_SCORE ?? 0.16),
    dataDir: process.env.LOCAL_DATA_DIR ?? defaultDataDir,
    snapshotRootDir: process.env.SNAPSHOT_ROOT_DIR ?? defaultSnapshotRoot,
    adminToken: rawAdminToken,
    corsOrigins: (process.env.CORS_ORIGINS ?? '*')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    allowedDomains: (
      process.env.ALLOWED_DOMAINS ?? 'www.au.bank.in,au.bank.in,www.aubank.in,aubank.in'
    )
      .split(',')
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean),
    ...overrides,
  };
}
