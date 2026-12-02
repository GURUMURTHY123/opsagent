/**
 * Typed access to environment variables. Everything the app needs from the
 * environment is read here once, so the rest of the code never touches
 * process.env directly (easier to test, and one place to see all knobs).
 */
export interface AppConfig {
  port: number;
  databaseUrl: string;
  redisUrl: string;
  anthropicApiKey: string | undefined;
  claudeModel: string;
  voyageApiKey: string | undefined;
  uploadDir: string;
  mcpToken: string;
  webOrigin: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    port: Number(env.PORT ?? 4000),
    databaseUrl: env.DATABASE_URL ?? 'postgresql://opsagent:opsagent@localhost:5433/opsagent',
    redisUrl: env.REDIS_URL ?? 'redis://localhost:6380',
    anthropicApiKey: env.ANTHROPIC_API_KEY,
    claudeModel: env.CLAUDE_MODEL ?? 'claude-opus-5',
    voyageApiKey: env.VOYAGE_API_KEY || undefined,
    uploadDir: env.UPLOAD_DIR ?? './uploads',
    mcpToken: env.MCP_TOKEN ?? 'dev-mcp-token',
    webOrigin: env.WEB_ORIGIN ?? 'http://localhost:3000',
  };
}

/** Injection token for the config object. */
export const APP_CONFIG = Symbol('APP_CONFIG');
