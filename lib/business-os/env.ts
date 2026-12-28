import "server-only";

export type BusinessOsConfig = {
  url: string;
  publishableKey: string;
  secretKey: string;
  telegramBotToken: string | null;
  telegramBotId: string | null;
  brokerEnabled: boolean;
};

export class BusinessOsUnconfiguredError extends Error {
  readonly code = "business_os_unconfigured";

  constructor() {
    super("business_os_unconfigured");
  }
}

function read(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

export function readBusinessOsConfig(): BusinessOsConfig | null {
  const url = read("BUSINESS_OS_SUPABASE_URL");
  const publishableKey = read("BUSINESS_OS_SUPABASE_PUBLISHABLE_KEY");
  const secretKey = read("BUSINESS_OS_SUPABASE_SECRET_KEY");
  if (!url || !publishableKey || !secretKey) return null;
  return {
    url,
    publishableKey,
    secretKey,
    telegramBotToken: read("BUSINESS_OS_TELEGRAM_BOT_TOKEN"),
    telegramBotId: read("BUSINESS_OS_TELEGRAM_BOT_ID"),
    brokerEnabled: read("BUSINESS_OS_TELEGRAM_SESSION_BROKER") === "enabled",
  };
}

export function requireBusinessOsConfig(): BusinessOsConfig {
  const config = readBusinessOsConfig();
  if (!config) throw new BusinessOsUnconfiguredError();
  return config;
}

/** Key for Ask. Optional: without it Ask saves the question and says it is not connected yet. */
export function readAnthropicKey(): string | null {
  return read("ANTHROPIC_API_KEY");
}

/** Model for support briefs and drafts when the default should not be used. */
export function readSupportModel(): string | null {
  return read("SUPPORT_AI_MODEL");
}
