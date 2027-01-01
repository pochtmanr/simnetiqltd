/** Support is independent of account sync. Register a product only once its ticket export is ready. */
type SupportProduct = {
  name: string;
  prefix: string;
  folder: string;
  origin: string;
  tokenEnv: string;
  locales: string[];
  paths: string[];
  /** The product's own ticket categories; anything else it sends reads as "other". */
  categories: readonly string[];
  /** The product answers `support/customer` with what it knows about a sender. */
  customerPanel?: boolean;
  /** The product reports the user's later messages on `support/messages` and delivers replies on `support/reply` (Telegram). */
  telegram?: boolean;
};

export const SUPPORT_PATH = "/api/internal/business-os/support";

export const SUPPORT_PRODUCTS: Record<string, SupportProduct> = {
  physics: {
    name: "Physics.explained",
    prefix: "PX",
    folder: "Support/Physics",
    origin: "https://physics.it.com",
    tokenEnv: "ACCOUNTS_PHYSICS_TOKEN",
    locales: ["en", "he"],
    paths: ["/", "/support", "/billing", "/account", "/sign-in", "/terms", "/privacy", "/cookies", "/connect", "/about", "/app"],
    categories: ["billing", "account", "app_problem", "content_error", "ask_tutor", "other"],
  },
  smscode: {
    name: "SMS Code",
    prefix: "SC",
    folder: "Support/SMS Code",
    origin: "https://simnetiq.xyz",
    tokenEnv: "SUPPORT_SMSCODE_TOKEN",
    locales: ["en", "ru", "zh", "hi", "es", "pt", "id", "ar", "fr", "tr", "de", "pl", "uk"],
    paths: ["/", "/support", "/terms-of-service", "/privacy-policy", "/cookie-policy"],
    categories: ["refund", "sms", "code", "coins", "account", "bug", "feature", "other"],
    customerPanel: true,
  },
  visapassage: {
    name: "VisaPassage",
    prefix: "VP",
    folder: "Support/VisaPassage",
    origin: "https://visapassage.com",
    tokenEnv: "SUPPORT_VISAPASSAGE_TOKEN",
    locales: ["en", "ru", "zh"],
    paths: ["/", "/contact", "/terms", "/privacy"],
    categories: ["general", "bug", "feature", "account", "payments", "refund", "data", "tracker", "api", "partnership", "privacy", "security", "careers", "telegram", "other"],
    customerPanel: true,
    telegram: true,
  },
};

export function supportProduct(project: string): SupportProduct | undefined {
  return Object.hasOwn(SUPPORT_PRODUCTS, project) ? SUPPORT_PRODUCTS[project] : undefined;
}

/** The product's endpoint: the ticket feed itself, or one of `messages`, `reply`, `customer` below it. */
export function supportEndpoint(project: string, part?: "messages" | "reply" | "customer"): string | null {
  const product = supportProduct(project);
  return product ? new URL(part ? `${SUPPORT_PATH}/${part}` : SUPPORT_PATH, product.origin).href : null;
}

/** A category as the product may report it: one from its own list, else "other". */
export function supportCategory(project: string, value: unknown): string {
  return typeof value === "string" && supportProduct(project)?.categories.includes(value) ? value : "other";
}

export function hasSupport(project: string, counts?: { byProject: Record<string, unknown> } | null): boolean {
  return !!supportProduct(project) || Object.hasOwn(counts?.byProject ?? {}, project);
}
