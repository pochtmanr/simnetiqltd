import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { bosStaticMarkup } from "@/tests/business-os/bos-render";
import { AdminSection } from "@/components/business-os/admin/sections";
import { WorkspaceSection } from "@/components/business-os/sections";
import { BusinessWorkspace } from "@/components/business-os/workspace";
import { ThemeProvider } from "@/components/theme-provider";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";

const query: WorkspaceQuery = {
  section: "overview",
  grain: "month",
  basis: "purchase",
  anchor: "2026-09-01",
  from: "2026-08-31T23:00:00.000Z",
  to: "2026-09-30T23:00:00.000Z",
  project: null,
  currency: null,
  source: null,
  status: null,
  metric: null,
};

const data: WorkspaceData = {
  projects: [{ id: "p1", slug: "doppler", name: "Doppler", state: "unverified", reportingEnabled: false }],
  categories: { rows: [{ code: "software", name: "Software" }] },
  company: {
    error: null,
    report: {
      basis: "purchase",
      grain: "month",
      coverage: "partial",
      exclusions: [{ projectSlug: "smscode", reason: "no_rows_for_basis", included: false }],
      buckets: [
        {
          from: query.from,
          to: query.to,
          partial: true,
          native: [
            {
              currency: "GBP",
              coverage: "partial",
              metrics: {
                gross_customer_sales: { amount: null, currency: "GBP", quality: "unavailable", reason: "no_sale_evidence", coverage: "missing" },
                net_proceeds: { amount: "4.00", currency: "GBP", quality: "estimated", reason: "estimated_fees", coverage: "partial" },
                direct_costs: { amount: null, currency: "GBP", quality: "unavailable", reason: "missing_direct_costs", coverage: "missing" },
                operating_expenses: { amount: "0.00", currency: "GBP", quality: "actual", reason: null, coverage: "complete" },
                operating_profit: { amount: null, currency: "GBP", quality: "unavailable", reason: "incomplete_operating_profit", coverage: "missing" },
                net_profit: { amount: null, currency: "GBP", quality: "unavailable", reason: "incomplete_other_income_financing_or_tax", coverage: "missing" },
              },
            },
          ],
          gbp: { reason: "missing_fx", policyVersion: null, metrics: null },
          allocation: { profit_before: null, allocation: null, profit_after: null, company_cost: null, unallocated: null, reason: "missing_fx" },
          cash: {
            balances: [{ snapshotKind: "cash", asOf: query.to, amount: "10.00", currency: "GBP", additive: false }],
            movements: [{ kind: "top_up", amount: "3.00", currency: "GBP" }],
            residuals: [{ amount: "1.00", currency: "GBP" }],
          },
          legacy: null,
        },
      ],
    },
  },
  byProject: [],
  drill: null,
  observations: { rows: [] },
  expenses: {
    rows: [
      {
        id: "e1",
        workflowKind: "expense",
        sourceOwner: "project",
        projectSlug: "doppler",
        status: "posted",
        vendor: "Host",
        amount: "2.00",
        currency: "GBP",
        dueOn: null,
        paidOn: null,
        serviceOn: null,
        taxAmount: null,
        postedEntryId: null,
        allocations: [],
      },
    ],
  },
  snapshots: { rows: [] },
  health: { rows: [{ connectionId: "c1", status: "outage", lastSuccessAt: null, lastErrorCode: "timeout" }] },
  connections: [],
  gates: { rows: [{ projectSlug: "doppler", dataset: "finance/balances", basis: "purchase", state: "unverified" }] },
  runs: { rows: [] },
  quarantine: { rows: [] },
};

async function tgSection(section: WorkspaceQuery["section"], extra: Partial<WorkspaceData> = {}) {
  return bosStaticMarkup(
    createElement(WorkspaceSection, {
      surface: "tg",
      base: "/tg",
      query: { ...query, section },
      data: { ...data, ...extra },
      canWrite: true,
    }),
  );
}

const PROJECT_SLUGS = ["doppler", "smscode", "physics", "visapassage"];

const profile = {
  userId: "u1",
  organizationId: "o1",
  organizationSlug: "simnetiq",
  role: "owner" as const,
  assurance: "aal2" as const,
  telegramLinked: true,
  sessionId: "s1",
  projects: data.projects,
};

/** Client sections call useRouter; static rendering has no app router, so give them an inert one. */
const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };

async function html(section: WorkspaceQuery["section"], extra: Partial<WorkspaceData> = {}, override: Partial<WorkspaceQuery> = {}) {
  return bosStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router as never },
      createElement(AdminSection, {
        query: { ...query, section, ...override },
        data: { ...data, ...extra },
        profile,
        canWrite: true,
        brokerEnabled: false,
        telegramConfigured: false,
      }),
    ),
  );
}

async function workspaceHtml(surface: "admin" | "tg", section: WorkspaceQuery["section"], extra: Partial<WorkspaceData> = {}) {
  const workspace = createElement(BusinessWorkspace, {
    surface,
    base: surface === "tg" ? "/tg" : "/admin",
    query: { ...query, section },
    data: { ...data, ...extra },
    profile,
    brokerEnabled: false,
    telegramConfigured: false,
  });
  if (surface === "tg") {
    return bosStaticMarkup(createElement(AppRouterContext.Provider, { value: router as never }, workspace));
  }
  return bosStaticMarkup(createElement(ThemeProvider, { initialChoice: "dark" }, workspace));
}

function resources(project: string) {
  return html("project", {}, { project, tab: "resources" });
}

test("overview renders unavailable money distinctly from an estimate and an actual zero", async () => {
  const markup = await html("overview");
  assert.match(markup, /Unavailable/);
  assert.match(markup, /Estimated/);
  assert.match(markup, /Unverified cash balance/);
  assert.match(markup, /the source is outage/);
  assert.doesNotMatch(markup, /placeholder/i);
  const statements = await html("reports");
  assert.match(statements, /£0\.00/);
  assert.match(statements, /Unavailable/);
  assert.match(statements, /Frozen SMS legacy snapshot is absent/);
  const cash = await html("accounts");
  assert.match(cash, /not revenue/);
  assert.match(cash, /£10\.00/);
  assert.match(cash, /not additive/);
});

test("source expenses stay read-only and the company checklist counts tagged files", async () => {
  assert.match(await html("expenses"), /edited in the source project and stays read-only/);
  assert.match(await html("records"), /The checklist could not be loaded/);
  const checklist = await html("records", { checklist: { filesByTag: { "req-articles": [{ id: "d1", title: "Articles.pdf" }] }, recent: [] } });
  assert.match(checklist, /1 of \d+ required documents on file/);
  assert.match(checklist, /Certificate of incorporation/);
  assert.match(checklist, /On file: Articles\.pdf/);
  assert.match(checklist, /Confirmation statement/);
  // Audience with no website and no exported analytics: one empty state that points at Sources.
  const audience = await html("traffic");
  assert.match(audience, /No website figures yet/);
  assert.match(audience, /href="\/admin\?section=integrations[^"]*"[^>]*>Open Sources/);
  assert.doesNotMatch(audience, /<table|Unavailable/);
  // The RevenueCat tab without RevenueCat data says so instead of showing zeros.
  assert.match(await html("subscriptions"), /RevenueCat figures are unavailable/);
});

test("overview shows project performance and does not invent a figure for a failed project", async () => {
  const markup = await html("overview", {
    byProject: [
      {
        slug: "doppler",
        error: null,
        report: {
          basis: "purchase",
          grain: "month",
          coverage: "partial",
          exclusions: [],
          buckets: [
            {
              from: query.from,
              to: query.to,
              partial: true,
              native: [
                {
                  currency: "USD",
                  coverage: "partial",
                  metrics: {
                    gross_customer_sales: { amount: "9.00", currency: "USD", quality: "actual", reason: null, coverage: "partial" },
                    net_proceeds: { amount: "8.00", currency: "USD", quality: "actual", reason: null, coverage: "partial" },
                    direct_costs: { amount: null, currency: "USD", quality: "unavailable", reason: "missing_direct_costs", coverage: "missing" },
                    operating_expenses: { amount: null, currency: "USD", quality: "unavailable", reason: null, coverage: "missing" },
                    operating_profit: { amount: "1.00", currency: "USD", quality: "actual", reason: null, coverage: "partial" },
                    net_profit: { amount: null, currency: "USD", quality: "unavailable", reason: null, coverage: "missing" },
                  },
                },
              ],
              gbp: { reason: null, policyVersion: null, metrics: null },
              allocation: { profit_before: null, allocation: null, profit_after: null, company_cost: null, unallocated: null, reason: null },
              cash: { balances: [], movements: [], residuals: [] },
              legacy: null,
            },
          ],
        },
      },
      { slug: "smscode", report: null, error: "permission_denied" },
    ],
  });
  assert.match(markup, /\$9\.00/);
  assert.match(markup, /\$8\.00/);
  assert.match(markup, /\$1\.00/);
  assert.match(markup, /project=doppler/);
  assert.match(markup, /permission denied/);
  assert.doesNotMatch(markup, /smscode[\s\S]{0,240}0\.00/);
});

test("gbp statement lines drill through with basis and window", async () => {
  const report = data.company.report;
  assert.ok(report);
  const markup = await html("reports", {
    company: {
      error: null,
      report: {
        ...report,
        buckets: report.buckets.map((bucket) => ({
          ...bucket,
          gbp: { reason: null, policyVersion: "fx-v1", metrics: bucket.native[0]?.metrics ?? null },
        })),
      },
    },
  });
  assert.match(markup, /GBP \(converted\)[\s\S]*section=sales&amp;grain=month&amp;basis=purchase&amp;anchor=2026-09-01&amp;metric=gross_customer_sales/);
  assert.match(markup, /1 Sept? 2026 – 30 Sept? 2026/);
  assert.match(markup, /fx-v1/);
});

test("overview shows the last successful sync", async () => {
  const markup = await html("overview", {
    connections: [
      {
        id: "c1",
        projectSlug: "doppler",
        environment: "production",
        baseUrl: "https://example.test",
        secretReference: "BUSINESS_OS_SOURCE_DOPPLER_PRODUCTION",
        enabled: true,
      },
    ],
    health: { rows: [{ connectionId: "c1", status: "ok", lastSuccessAt: "2026-09-29T12:00:00.000Z", lastErrorCode: null }] },
  });
  assert.match(markup, /Doppler/);
  assert.match(markup, /Synced \d+ days ago/);
  assert.match(markup, /title="2026-09-29T12:00:00.000Z"/);
});

test("money and more link the remaining desktop sections", async () => {
  assert.match(await tgSection("money"), /section=subscriptions/);
  assert.match(await tgSection("money"), /section=reports/);
  assert.match(await tgSection("more"), /section=integrations/);
});

test("statements show the active figures and the csv link", async () => {
  const markup = await html("reports");
  assert.ok(markup.indexOf(">Sales<") >= 0);
  assert.ok(markup.indexOf("Download CSV") >= 0);
  assert.match(markup, /\/api\/business-os\/finance\/exports\/csv\?/);
  assert.match(markup, /£4\.00/);
});

test("tg home shows the period, headline figures, and project rows", async () => {
  const markup = await workspaceHtml("tg", "overview", {
    byProject: [
      {
        slug: "doppler",
        error: null,
        report: {
          basis: "purchase",
          grain: "month",
          coverage: "partial",
          exclusions: [],
          buckets: [
            {
              from: query.from,
              to: query.to,
              partial: true,
              native: [
                {
                  currency: "USD",
                  coverage: "partial",
                  metrics: {
                    gross_customer_sales: { amount: "9.00", currency: "USD", quality: "actual", reason: null, coverage: "partial" },
                    net_proceeds: { amount: "8.00", currency: "USD", quality: "actual", reason: null, coverage: "partial" },
                    direct_costs: { amount: null, currency: "USD", quality: "unavailable", reason: "missing_direct_costs", coverage: "missing" },
                    operating_expenses: { amount: null, currency: "USD", quality: "unavailable", reason: null, coverage: "missing" },
                    operating_profit: { amount: "1.00", currency: "USD", quality: "actual", reason: null, coverage: "partial" },
                    net_profit: { amount: null, currency: "USD", quality: "unavailable", reason: null, coverage: "missing" },
                  },
                },
              ],
              gbp: { reason: null, policyVersion: null, metrics: null },
              allocation: { profit_before: null, allocation: null, profit_after: null, company_cost: null, unallocated: null, reason: null },
              cash: { balances: [], movements: [], residuals: [] },
              legacy: null,
            },
          ],
        },
      },
      { slug: "smscode", report: null, error: "permission_denied" },
    ],
  });
  assert.match(markup, /<h1[^>]*>September 2026<\/h1>/);
  assert.doesNotMatch(markup, /<h1[^>]*>Telegram<\/h1>/);
  assert.match(markup, /Unavailable/);
  assert.match(markup, /4\.00 GBP/);
  assert.doesNotMatch(markup, /0\.00 GBP/);
  assert.match(markup, /Attention/);
  // Nothing has synced, so the one thing to act on is connecting a source, not the coverage it causes.
  assert.match(markup, /No data source is connected yet/);
  assert.doesNotMatch(markup, /Report coverage is|dataset gates are unverified/);
  assert.match(markup, /9\.00 USD/);
  assert.match(markup, /8\.00 USD/);
  assert.match(markup, /1\.00 USD/);
  assert.match(markup, /project=doppler/);
  assert.match(markup, /permission denied/);
  assert.doesNotMatch(markup, /smscode[\s\S]{0,240}0\.00/);
  assert.match(markup, /Month · purchase · 2026-09-01 · All projects/);
  assert.match(markup, /name="currency"/);
  assert.match(markup, /name="from"/);
  assert.match(markup, /name="status"/);
  assert.match(markup, /section=add/);
  assert.match(markup, /No source connection is registered/);
});

test("tg home shows verified cash when attention is empty", async () => {
  const report = data.company.report;
  assert.ok(report);
  const markup = await workspaceHtml("tg", "overview", {
    company: {
      error: null,
      report: {
        ...report,
        coverage: "complete",
        exclusions: [],
        buckets: report.buckets.map((bucket) => ({
          ...bucket,
          cash: { ...bucket.cash, residuals: [] },
        })),
      },
    },
    connections: [{ id: "c1", projectSlug: "doppler", environment: "production", baseUrl: "https://example.test", secretReference: "BUSINESS_OS_SOURCE_DOPPLER_PRODUCTION", enabled: true }],
    health: { rows: [{ connectionId: "c1", status: "ok", lastSuccessAt: "2026-09-29T12:00:00.000Z", lastErrorCode: null }] },
    gates: { rows: [{ projectSlug: "doppler", dataset: "finance/balances", basis: "purchase", state: "verified" }] },
  });
  assert.match(markup, /10\.00 GBP/);
  assert.match(markup, /Verified cash/);
  assert.match(markup, /section=accounts/);
  assert.doesNotMatch(markup, /Attention/);
});

test("tg money, more, documents, and reports stay in the same system", async () => {
  assert.match(await workspaceHtml("tg", "money"), /section=subscriptions/);
  assert.match(await workspaceHtml("tg", "money"), /section=reports/);
  assert.match(await workspaceHtml("tg", "money"), /the source is outage/);
  assert.match(await workspaceHtml("tg", "more"), /section=integrations/);
  assert.match(await workspaceHtml("tg", "more"), /section=timeline/);
  assert.match(await workspaceHtml("tg", "documents", { documents: { rows: [] } }), /No files yet/);
  const reports = await workspaceHtml("tg", "reports");
  assert.match(reports, /0\.00 GBP/);
  assert.match(reports, /Unavailable/);
  assert.match(reports, /not revenue/);
  assert.match(reports, /not additive/);
  assert.match(reports, /Unverified cash balance/);
  assert.match(reports, /Frozen SMS legacy snapshot is absent/);
});

test("admin keeps the grouped sidebar, the mobile tab bar, and the period filters", async () => {
  const markup = await workspaceHtml("admin", "overview");
  assert.match(markup, /<h1[^>]*>Overview<\/h1>/);
  assert.match(markup, /class="bos-sidebar"/);
  assert.match(markup, />Dashboard<[\s\S]*>Money<[\s\S]*>Apps<[\s\S]*>Brain<[\s\S]*>Plan<[\s\S]*>System</);
  assert.match(markup, />Brain</);
  assert.match(markup, /class="bos-tabbar"/);
  assert.match(markup, /aria-label="Previous period"/);
  assert.match(markup, /September 2026/);
  assert.match(markup, /aria-label="Count sales when"/);
  assert.match(markup, />Filters</);
  assert.match(markup, /Unverified cash balance/);
  assert.doesNotMatch(markup, /<summary/);
  assert.doesNotMatch(markup, /grid-cols-5/);
  assert.doesNotMatch(markup, /bos-topbar/);
  assert.doesNotMatch(markup, /aria-label="Account and theme"/);
  assert.match(markup, /bos-side-account[\s\S]*>Settings</);
});

test("today lists every product with its status and links each to its own tab", async () => {
  const markup = await html("home");
  assert.match(markup, /Doppler VPN[\s\S]*SMS Code[\s\S]*Physics\.explained[\s\S]*VisaPassage[\s\S]*Calendar/);
  assert.match(markup, /class="bos-row bos-project-row" href="\/admin\?section=project[^"]*project=doppler"/);
  assert.match(markup, /class="bos-row bos-project-row" href="\/admin\?section=project[^"]*project=smscode"/);
  assert.match(markup, /logos%2Fdoppler\.svg|logos\/doppler\.svg/);
  assert.match(markup, /logos%2Fsmscode\.svg|logos\/smscode\.svg/);
  // The project in the books has no source yet: it says so instead of "Unverified", and shows no invented user count.
  assert.match(markup, /Not connected/);
  assert.doesNotMatch(markup, /Unverified<|dataset gates/);
  assert.match(markup, /monthly users/);
  assert.match(await html("home", { tasks: { rows: [] } }), /class="bos-icon-title"><svg[^>]*>.*?<\/svg>Tasks</);
  assert.doesNotMatch(markup, /Next steps|Up next/);
  // Links, consoles and servers moved to the project tab.
  assert.doesNotMatch(markup, /db\.dopplervpn\.org|bos-hub-link/);
});

test("monthly users come from the imported analytics snapshot, per product and in total", async () => {
  const markup = await html("home", {
    snapshots: {
      rows: [
        {
          dataset: "analytics/ga4_period_unique_users",
          snapshotId: "s-mau",
          status: "current",
          grain: null,
          timezone: "Europe/London",
          coverage: "complete",
          dataAsOf: "2026-09-29T12:00:00.000Z",
          projectSlug: "doppler",
          connectionId: "c1",
          body: { project_id: "doppler", provider: "ga4", report: "ga4_period_unique_users", availability: "available", rows: [{ active_users: 12345 }] },
        },
      ],
    },
  });
  assert.match(markup, /12,345<\/span><span class="bos-caption[^"]*"><svg[^>]*>[\s\S]*?<\/svg>monthly users/);
  assert.match(markup, /Monthly users[\s\S]*12,345[\s\S]*Website visitors, last 30 days · 1 product/);
});

test("Resources holds the backend, hosting, sites and servers on every device", async () => {
  const markup = await resources("doppler");
  assert.match(markup, /db\.dopplervpn\.org/);
  assert.match(markup, /Azure · doppler-core/);
  assert.match(markup, /href="https:\/\/admin\.dopplervpn\.org\/admin-dvpn\/statistics"/);
  assert.doesNotMatch(markup, /vercel\.com\/romans-projects-a19aa0c4/);
  assert.match(markup, /Microsoft Azure[\s\S]*🇸🇪[\s\S]*Sweden/);
  assert.match(markup, /href="https:\/\/my\.fotbo\.com\/openstack\/instances"[\s\S]*Netherlands/);
  assert.match(markup, /href="https:\/\/my\.digitalcloud\.pro\/"[\s\S]*St Petersburg/);
  assert.doesNotMatch(markup, /Provider not recorded/);
  assert.match(markup, /src="\/logos\/providers\/azure\.svg"/);
  assert.match(markup, /src="\/logos\/providers\/fotbo\.png"/);
  assert.match(markup, /src="\/logos\/providers\/digitalcloud\.png"/);
  assert.doesNotMatch(markup, /data-phone-hidden/);
  const overview = await html("project", {}, { project: "doppler" });
  assert.match(overview, /section=overview(?:&amp;|&)[^"]*project=doppler|project=doppler[^"]*section=overview/);
  assert.match(overview, /Not connected/);
  assert.doesNotMatch(overview, /db\.dopplervpn\.org/);
  const sms = await resources("smscode");
  assert.match(sms, /supabase\.com\/dashboard\/project\/zkuwqvtwlomktysuymyw/);
  assert.match(sms, /href="https:\/\/simnetiq\.xyz\/admin"/);
});

test("hub links carry their brand icon, with dark marks flagged for the dark theme", async () => {
  const markup = (await Promise.all(PROJECT_SLUGS.map((slug) => resources(slug)))).join("");
  assert.match(markup, /src="\/logos\/brands\/supabase\.svg"/);
  assert.match(markup, /src="\/logos\/brands\/telegram\.svg"[^>]*>[\s\S]*?Telegram mini app/);
  assert.match(markup, /src="\/logos\/brands\/vercel\.svg"[^>]*bos-hub-brand--dark/);
  assert.match(markup, /class="bos-hub-link__label">App Store Connect</);
});

test("each project has its own sidebar tab and page", async () => {
  const markup = await workspaceHtml("admin", "project", { ...data });
  assert.match(markup, /href="\/admin\?section=project[^"]*project=doppler"[^>]*>[\s\S]*?Doppler VPN/);
  assert.match(markup, /href="\/admin\?section=project[^"]*project=smscode"[^>]*>[\s\S]*?SMS Code/);

  const page = await bosStaticMarkup(
    createElement(
      ThemeProvider,
      { initialChoice: "dark" },
      createElement(BusinessWorkspace, {
        surface: "admin",
        base: "/admin",
        query: { ...query, section: "project", project: "smscode" },
        data,
        profile,
        brokerEnabled: false,
        telegramConfigured: false,
      }),
    ),
  );
  assert.match(page, /<h1 class="bos-title">SMS Code<\/h1>/);
  assert.match(page, /aria-current="page"[^>]*title="SMS Code"|title="SMS Code"[^>]*aria-current="page"/);
  assert.match(page, /project=smscode&amp;tab=resources">Resources/);
  assert.match(await resources("smscode"), /href="https:\/\/simnetiq\.xyz\/admin"/);
  assert.doesNotMatch(page, /www\.dopplervpn\.org/);
  // Leaving a project page drops the project rather than carrying it in as a filter.
  assert.match(page, /href="\/admin\?section=sales&amp;grain=month&amp;basis=purchase&amp;anchor=2026-09-01"/);
});

const bankBase = {
  configured: true,
  connectedAt: null,
  lastRun: null,
  lastSuccessAt: null,
  accounts: [],
  transactions: [],
  truncated: false,
  rules: [],
};

test("bank before connecting explains setup, and only the owner sees Connect", async () => {
  const unconfigured = await html("bank", { bank: { ...bankBase, configured: false } });
  assert.match(unconfigured, /Not connected/);
  assert.match(unconfigured, /REVOLUT_CLIENT_ID/);
  assert.doesNotMatch(unconfigured, />Connect Revolut</);

  const ready = await html("bank", { bank: bankBase });
  assert.match(ready, />Connect Revolut</);
  assert.match(ready, /No bank data yet/);
  assert.match(await html("bank", { bank: { error: "unavailable" } }), /Bank data is unavailable/);
});

test("bank shows balances, cash flow by category, transactions and the callback notice", async () => {
  const markup = await html("bank", {
    bankNotice: "connected",
    bank: {
      ...bankBase,
      connectedAt: "2026-11-08T09:00:00Z",
      lastRun: { outcome: "committed", finishedAt: "2026-11-08T09:30:00Z", rows: 3 },
      lastSuccessAt: "2026-11-08T09:30:00Z",
      accounts: [{ id: "a1", name: "Main", currency: "GBP", balance: "1520.40", state: "active", asOf: "2026-11-08T09:30:00Z" }],
      transactions: [
        { id: "t1", accountId: "a1", kind: "card_payment", state: "completed", createdAt: "2026-09-03T10:00:00Z", completedAt: "2026-09-03T10:01:00Z", amount: "-42.50", fee: "0", currency: "GBP", description: "Microsoft*Azure", counterparty: "Microsoft Azure", reference: null, category: "hosting", categorySource: "rule" },
        { id: "t2", accountId: "a1", kind: "transfer", state: "completed", createdAt: "2026-09-04T10:00:00Z", completedAt: "2026-09-04T10:01:00Z", amount: "310.00", fee: "0", currency: "GBP", description: "Apple payout", counterparty: null, reference: null, category: null, categorySource: null },
      ],
      rules: [{ id: "r1", match: "azure", category: "hosting" }],
    },
  });
  assert.match(markup, /Revolut is connected and the first pull is in/);
  assert.match(markup, /Connected/);
  assert.match(markup, /Main · GBP/);
  assert.match(markup, /1,520\.40/);
  assert.match(markup, /Money in[\s\S]*310\.00/);
  assert.match(markup, /Hosting &amp; servers[\s\S]*42\.50/);
  assert.match(markup, /1 uncategorised transaction/);
  assert.match(markup, /Microsoft Azure/);
  assert.match(markup, /“azure”/);
  assert.match(markup, />Disconnect</);
});

test("an unknown project says so", async () => {
  assert.match(
    await bosStaticMarkup(
      createElement(AppRouterContext.Provider, { value: router as never }, createElement(AdminSection, { query: { ...query, section: "project", project: "nope" }, data, profile, canWrite: true, brokerEnabled: false, telegramConfigured: false })),
    ),
    /No project called/,
  );
});

test("account page holds security, team and folded preferences", async () => {
  const markup = await workspaceHtml("admin", "settings");
  assert.match(markup, />Security<[\s\S]*>Change password<[\s\S]*>Team<[\s\S]*>Preferences</);
  assert.match(markup, />Match device</);
  assert.match(markup, />Log out</);
});

test("admin sources page lists connections, datasets, and unknown datasets generically", async () => {
  const markup = await html("integrations", {
    connections: [{ id: "c1", projectSlug: "doppler", environment: "production", baseUrl: "https://example.test", secretReference: "BUSINESS_OS_SOURCE_DOPPLER_PRODUCTION", enabled: true }],
    health: { rows: [{ connectionId: "c1", status: "degraded", lastSuccessAt: null, lastErrorCode: "timeout" }] },
    sync: {
      datasets: [],
      runs: [],
      health: [{ connectionId: "c1", status: "degraded", lastSuccessAt: null, lastErrorCode: "timeout", lastErrorDetail: "No answer within 18 s (attempt 3 of 3)", lastErrorAt: null, lagSeconds: null, failingDatasets: 1 }],
    },
    snapshots: {
      rows: [
        { dataset: "billing/invoices", snapshotId: "s1", status: "current", grain: "day", timezone: "UTC", coverage: "complete", dataAsOf: "2026-09-29T12:00:00.000Z", projectSlug: "doppler", connectionId: "c1", body: { rows: [{ invoice: "A1", total: "5.00" }] } },
      ],
    },
  });
  assert.match(markup, /Doppler/);
  assert.match(markup, /Some datasets failing/);
  assert.match(markup, /1 failing · No answer/);
  assert.match(markup, /No answer within 18 s/);
  assert.match(markup, /Refresh datasets/);
  assert.match(markup, /billing · invoices/);
  assert.match(markup, /BUSINESS_OS_SOURCE_DOPPLER_PRODUCTION/);
});

test("sources shows an unconnected project with a way to connect it", async () => {
  const markup = await html("integrations");
  assert.match(markup, /Doppler/);
  assert.match(markup, /Not connected/);
  assert.match(markup, />Connect</);
  assert.doesNotMatch(markup, /No sources yet|Add reference/);
});

function isoDay(offset: number): string {
  const value = new Date();
  value.setUTCHours(12, 0, 0, 0);
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}

test("today shows overdue actions, upcoming items, and skips past events", async () => {
  const markup = await html("home", {
    upcoming: {
      rows: [
        { kind: "service_renewal", sourceId: "r1", occursOn: isoDay(-3), title: "Domain renewal", projectSlug: null, editable: false },
        { kind: "manual", sourceId: "m1", occursOn: isoDay(-2), title: "Past meetup", projectSlug: null, editable: true },
        { kind: "finance_due", sourceId: "e1", occursOn: isoDay(4), title: "Hetzner", projectSlug: "doppler", editable: false },
      ],
    },
  });
  assert.match(markup, /Domain renewal[\s\S]*Overdue/);
  assert.match(markup, /Hetzner/);
  assert.match(markup, /Expense due · doppler/);
  assert.doesNotMatch(markup, /Past meetup/);
  assert.match(markup, /section=timeline/);
});

test("today says when the timeline cannot be read instead of showing nothing due", async () => {
  assert.match(await html("home", { upcoming: { error: "unavailable" } }), /timeline is unavailable/);
  assert.match(await html("home", { upcoming: { rows: [] } }), /Nothing due/);
});

test("the app store placeholder still renders", async () => {
  assert.match(await html("appstore"), /App Store is coming next/);
});

test("ask lists chats, offers starter questions and says when Claude is not connected", async () => {
  const markup = await html("ask", { ask: { threads: [{ id: "t1", title: "Server spend in November", updatedAt: "2026-12-01T10:00:00Z", messages: 2 }], configured: false } });
  assert.match(markup, /Server spend in November/);
  assert.match(markup, /Ask about your company/);
  assert.match(markup, /isn&#x27;t connected to Claude yet/);
  assert.doesNotMatch(await html("ask", { ask: { threads: [], configured: true } }), /isn&#x27;t connected/);
  assert.match(await html("ask", { ask: { error: "unavailable" } }), /could not load your chats/);
});

test("projects lists every product grouped by reporting state, with its figures link", async () => {
  const markup = await html("projects");
  assert.match(markup, /Doppler VPN/);
  assert.match(markup, /Links only|Reporting|Setting up/);
  assert.match(markup, /Sites up/);
});

const documentRow = {
  id: "d1",
  title: "Hetzner invoice",
  folder: "Finance/2026",
  origin: "central" as const,
  category: null,
  vendor: "Hetzner",
  tags: ["hosting"],
  projectSlug: null,
  documentOn: null,
  mimeType: "application/pdf",
  byteSize: 2048,
  uploadStatus: "stored",
  summary: null,
  createdAt: "2026-11-01T10:00:00.000Z",
};

test("files shows the folder tree, folder tiles, upload controls, and every file at the root", async () => {
  const markup = await html("documents", { documents: { rows: [documentRow, { ...documentRow, id: "d2", title: "Half upload", folder: "", uploadStatus: "pending" }] } });
  // Company details moved to the Company panel in the page head; Files keeps only the storage line above the browser.
  assert.doesNotMatch(markup, /Company info/);
  assert.match(markup, /bos-storage-line/);
  assert.match(markup, /free/);
  assert.match(markup, /aria-label="Folders"/);
  assert.match(markup, /Connectors/);
  assert.match(markup, /Storage/);
  assert.match(markup, />Finance</);
  assert.match(markup, />2026</);
  assert.match(markup, />Upload</);
  assert.match(markup, /Half upload/);
  assert.match(markup, /Incomplete/);
  // The root is "All files": files inside folders are listed too, with their folder, under tiles for the top-level folders.
  assert.match(markup, /Hetzner invoice/);
  assert.match(markup, /Finance\/2026/);
  assert.match(markup, /class="bos-ftile"[^]*?>Finance</);
  assert.match(markup, /1 file · 2(\.0)? KB/);
});

test("files says when it cannot load instead of showing an empty folder", async () => {
  assert.match(await html("documents", { documents: { error: "unavailable" } }), /Files are unavailable/);
  assert.match(await html("documents", { documents: { rows: [] } }), /No files yet/);
});

test("notes browses like Files: folder tree, tiles and every note", async () => {
  const markup = await html("notes", {
    notes: {
      rows: [
        { id: "n1", title: "Roadmap", key: "roadmap", folder: "Plans", tags: ["plan"], documentId: null, updatedAt: "2026-11-08T10:00:00.000Z" },
        { id: "n2", title: "Pricing", key: "pricing", folder: "", tags: [], documentId: null, updatedAt: "2026-11-07T10:00:00.000Z" },
      ],
      links: [{ from: "n1", toKey: "pricing" }],
    },
  });
  // "All notes" lists every note, newest first, under a folder tree and tiles for the subfolders.
  assert.match(markup, /aria-label="Note folders"/);
  assert.match(markup, /class="bos-ftile"/);
  assert.match(markup, /Roadmap/);
  assert.match(markup, /Pricing/);
  assert.match(markup, /2 notes · 1 link/);
  assert.match(markup, />Graph</);
  assert.match(markup, />Vault</);
});

test("notes says when it cannot load", async () => {
  assert.match(await html("notes", { notes: { error: "unavailable" } }), /Notes are unavailable/);
  assert.match(await html("notes", { notes: { rows: [], links: [] } }), /Write your first note/);
});

const rcStatus = (slug: string, fetchedAt: string | null) => ({ slug, configured: true, currency: "USD", overview: { revenue: 101.31, new_customers: 887, active_users: 1577 }, fetchedAt, lastRunAt: fetchedAt, lastError: null });
const rcDays = [
  { project: "doppler", chart: "mrr", segment: "total", day: "2026-09-10", value: 112.4 },
  { project: "doppler", chart: "actives", segment: "total", day: "2026-09-10", value: 22 },
  { project: "doppler", chart: "revenue", segment: "total", day: "2026-09-10", value: 19.57 },
  { project: "doppler", chart: "revenue", segment: "app_store", day: "2026-09-10", value: 19.57 },
  { project: "smscode", chart: "revenue", segment: "total", day: "2026-09-10", value: 40 },
  { project: "smscode", chart: "revenue", segment: "app_store", day: "2026-09-10", value: 40 },
  { project: "smscode", chart: "transactions", segment: "total", day: "2026-09-10", value: 8 },
];

const rcAgg = (project: string, chart: string, value: number, dim = "total", segment = "total") => ({ project, chart, dim, segment, value });
const rcPeriod = [
  rcAgg("doppler", "revenue", 19.57),
  rcAgg("doppler", "proceeds", 13.7),
  rcAgg("doppler", "mrr", 112.4),
  rcAgg("doppler", "actives", 22),
  rcAgg("doppler", "revenue", 19.57, "store", "app_store"),
  rcAgg("smscode", "revenue", 40),
  rcAgg("smscode", "proceeds", 28),
  rcAgg("smscode", "transactions", 8),
  rcAgg("smscode", "revenue", 40, "store", "app_store"),
  rcAgg("smscode", "revenue", 30, "product", "com.simnetiq.smscode.coins20"),
  rcAgg("smscode", "revenue", 25, "country", "France"),
];
const rcMonthly = [
  { project: "doppler", chart: "mrr", month: "2026-09-01", value: 112.4 },
  { project: "doppler", chart: "revenue", month: "2026-09-01", value: 19.57 },
  { project: "smscode", chart: "revenue", month: "2026-09-01", value: 40 },
];

test("the RevenueCat tab compares apps, with products, countries, stores and history", async () => {
  const day = (iso: string) => iso.slice(0, 10);
  const projects = [rcStatus("doppler", new Date().toISOString()), { ...rcStatus("smscode", new Date().toISOString()), labels: { "com.simnetiq.smscode.coins20": "20 Coins" } }];
  const rc = { from: day(query.from), to: "2026-09-30", prevFrom: "2026-08-01", prevTo: "2026-08-31", projects, days: rcDays, period: rcPeriod, previous: [], monthly: rcMonthly };
  const markup = await html("subscriptions", { rc });
  assert.match(markup, /This period/);
  assert.match(markup, /Compare apps/);
  assert.match(markup, /One-time purchases/);
  assert.match(markup, /Doppler VPN/);
  assert.match(markup, /SMS Code/);
  assert.match(markup, /20 Coins/);
  assert.match(markup, /France/);
  assert.match(markup, /App Store/);
  assert.match(markup, /Proceeds/);
  assert.match(markup, /History and valuation figures/);
  assert.match(markup, /Download for valuation/);
  assert.match(markup, /Sync now/);
  // Charts open in a popup and export; legends carry each app's total; breakdown tables sort and download.
  assert.equal(markup.match(/aria-label="Open chart"/g)?.length, 3);
  assert.match(markup, /aria-label="Chart actions"/);
  assert.match(markup, /title="Hide SMS Code"[^>]*>.*?\$40\.00/);
  assert.match(markup, /class="bos-sort"/);
  assert.match(markup, /aria-label="Download Products as CSV"/);
  assert.match(markup, /class="bos-card bos-kpi bos-kpi--toggle"/);
  // SMS Code alone sells one-time purchases: no subscription block.
  const sms = await html("subscriptions", { rc }, { project: "smscode" });
  assert.doesNotMatch(sms, /Compare apps/);
  assert.doesNotMatch(sms, /MRR at month end/);
  const sales = await html("sales", { rc });
  assert.match(sales, /SMS Code: in-app sales \(RevenueCat\)/);
  assert.match(sales, /Average purchase/);
  assert.match(await html("traffic", { rc }), /Revenue per visitor/);
});

test("the RevenueCat tab says RevenueCat is not connected when no keys are set", async () => {
  const rc = { from: "2026-09-01", to: "2026-09-30", prevFrom: "2026-08-02", prevTo: "2026-08-31", projects: [{ ...rcStatus("doppler", null), configured: false }, { ...rcStatus("smscode", null), configured: false }], days: [], period: [], previous: [], monthly: [] };
  assert.match(await html("subscriptions", { rc }), /RevenueCat is not connected/);
  assert.doesNotMatch(await html("sales", { rc }), /in-app sales/);
});

test("figures pulled from Google carry the Google Analytics or Search Console mark", async () => {
  const GA = /fill="#f9ab00"/;
  const GSC = /fill="#4285f4"/;
  const pull = { lastRunAt: "2026-09-29T12:00:00.000Z", lastOkAt: "2026-09-29T12:00:00.000Z", lastError: null };
  const site = (slug: string, projectSlug: string | null, domain: string, extra: object = {}) => ({
    id: `w-${slug}`,
    slug,
    projectSlug,
    domain,
    ga4PropertyId: "123456789",
    ga4MeasurementId: null,
    gscSiteUrl: `sc-domain:${domain}`,
    timezone: "Europe/London",
    enabled: true,
    ga4: pull,
    gsc: pull,
    ...extra,
  });
  const direct = (siteSlug: string, project: string, report: string, provider: string, rows: Record<string, unknown>[]) => ({
    dataset: `analytics/${report}`,
    snapshotId: `web.${siteSlug}.${report}`,
    status: "current",
    grain: "period",
    timezone: "Europe/London",
    coverage: "complete",
    dataAsOf: "2026-09-29T12:00:00.000Z",
    projectSlug: project,
    connectionId: null,
    origin: "direct" as const,
    site: siteSlug,
    body: { project_id: project, site: siteSlug, provider, report, availability: "available", source_timezone: "Europe/London", rows },
  });
  const extra: Partial<WorkspaceData> = {
    web: {
      serviceAccount: "reader@example.iam.gserviceaccount.com",
      sites: [
        site("doppler", "doppler", "dopplervpn.org", { ga4: { ...pull, lastError: "ga4_no_access" } }),
        site("simnetiq", null, "simnetiq.com"),
      ],
    },
    snapshots: {
      rows: [
        direct("doppler", "doppler", "ga4_period_unique_users", "ga4", [{ active_users: 321 }]),
        direct("simnetiq", "simnetiq", "gsc_dimension_rows", "gsc", [{ query: "simnetiq", clicks: 4, impressions: 40, ctr: "0.1", position: "2.5" }]),
      ],
    },
  };

  const traffic = await html("traffic", extra);
  assert.match(traffic, /Doppler<\/a><span class="bos-caption block">dopplervpn\.org/);
  assert.match(traffic, /simnetiq\.com · Company site/);
  assert.match(traffic, GA);
  assert.match(traffic, GSC);
  // Every Google Analytics figure of one site carries the mark.
  const doppler = await html("traffic", extra, { project: "doppler" });
  assert.match(doppler, /class="bos-kpi__icon[^"]*"><span[^>]*title="Google Analytics">[\s\S]*?Users, 30 days[\s\S]*?321/);

  const sources = await html("integrations", extra);
  assert.match(sources, /Google Analytics &amp; Search Console/);
  assert.match(sources, /reader@example\.iam\.gserviceaccount\.com/);
  assert.match(sources, /dopplervpn\.org/);
  assert.match(sources, /Add reader@example\.iam\.gserviceaccount\.com as Viewer in GA4 property 123456789/);
  // Direct rows belong to their website card, not to "Other data".
  assert.doesNotMatch(sources, /Other imported data/);

  const home = await html("overview", extra);
  assert.match(home, /dopplervpn\.org · Google Analytics: Add reader@/);
  assert.match(home, GA);
});

test("the Audience tab scopes to one project, lists every site without one, and shows each report once", async () => {
  const ok = { lastRunAt: "2026-09-29T12:00:00.000Z", lastOkAt: "2026-09-29T12:00:00.000Z", lastError: null };
  const never = { lastRunAt: null, lastOkAt: null, lastError: null };
  const site = (slug: string, projectSlug: string | null, domain: string, connected = true) => ({
    id: `w-${slug}`,
    slug,
    projectSlug,
    domain,
    ga4PropertyId: connected ? "123456789" : null,
    ga4MeasurementId: null,
    gscSiteUrl: connected ? `sc-domain:${domain}` : null,
    timezone: "Europe/London",
    enabled: true,
    ga4: connected ? ok : never,
    gsc: connected ? ok : never,
  });
  const snapshot = (project: string, report: string, rows: Record<string, unknown>[], direct: boolean, body: object = {}) => ({
    dataset: `analytics/${report}`,
    snapshotId: `${direct ? "web" : "imported"}.${project}.${report}`,
    status: "current",
    grain: "period",
    timezone: "Europe/London",
    coverage: "complete",
    dataAsOf: "2026-09-29T12:00:00.000Z",
    projectSlug: project,
    connectionId: direct ? null : "c1",
    ...(direct ? { origin: "direct" as const, site: project } : {}),
    body: { project_id: project, provider: report.startsWith("gsc") ? "gsc" : "ga4", report, availability: "available", source_timezone: "Europe/London", rows, ...body },
  });
  const queries = Array.from({ length: 13 }, (_, index) => ({ query: `query ${index + 1}`, clicks: 50 - index, impressions: 500, ctr: "0.1", position: "3.5" }));
  const extra: Partial<WorkspaceData> = {
    projects: [
      { id: "p1", slug: "doppler", name: "Doppler", state: "verified", reportingEnabled: true },
      { id: "p2", slug: "smscode", name: "SMS Code", state: "verified", reportingEnabled: true },
      { id: "p3", slug: "physics", name: "Physics", state: "verified", reportingEnabled: true },
    ],
    web: {
      serviceAccount: "reader@example.iam.gserviceaccount.com",
      sites: [site("doppler", "doppler", "dopplervpn.org"), site("smscode", "smscode", "simnetiq.xyz"), { ...site("physics", "physics", "physics.explained", false), ga4PropertyId: "987654321" }],
    },
    snapshots: {
      rows: [
        // Doppler has the same reports twice: its own export and the direct pull.
        snapshot("doppler", "ga4_period_unique_users", [{ active_users: 11111 }], false),
        snapshot("doppler", "gsc_dimension_rows", [{ query: "from the export", clicks: 9, impressions: 90, ctr: "0.1", position: "1.0" }], false),
        snapshot("doppler", "ga4_period_unique_users", [{ active_users: 4321 }], true, { windows: [{ days: 7, active_users: 1200 }, { days: 30, active_users: 4321 }, { days: 90, active_users: 9876 }] }),
        snapshot("doppler", "gsc_daily_totals", [{ date: "2026-09-28", clicks: 30, impressions: 1000, ctr: "0.03", position: "7.5" }], true),
        snapshot("doppler", "gsc_dimension_rows", queries, true),
        snapshot("smscode", "ga4_period_unique_users", [{ active_users: 2468 }], true),
      ],
    },
  };

  // No project: one row per site with its headline figures, linking into the project view; no site's breakdowns.
  const all = await html("traffic", extra);
  assert.match(all, /aria-current="true">All sites</);
  assert.match(all, /href="\/admin\?section=traffic[^"]*project=doppler">Doppler<\/a><span class="bos-caption block">dopplervpn\.org<\/span><\/td><td[^>]*>4,321</);
  assert.match(all, /href="\/admin\?section=traffic[^"]*project=smscode">SMS Code<\/a>[\s\S]*?2,468/);
  assert.match(all, /project=physics">Physics<\/a>[\s\S]*?Waiting for data/);
  assert.doesNotMatch(all, /Search queries|query 1<|Users, 7 days/);
  assert.doesNotMatch(all, /11,111/);

  // One project: its site only, Google Analytics and Search Console as separate groups, each dated once.
  const doppler = await html("traffic", extra, { project: "doppler" });
  assert.match(doppler, /aria-current="true">Doppler</);
  for (const figure of [/Users, 7 days[\s\S]*?1,200/, /Users, 30 days[\s\S]*?4,321/, /Users, 90 days[\s\S]*?9,876/, /Clicks[\s\S]*?30/, /Impressions[\s\S]*?1,000/, /CTR[\s\S]*?3\.0%/, /Average position[\s\S]*?7\.5/]) assert.match(doppler, figure);
  assert.doesNotMatch(doppler, /2,468|simnetiq\.xyz|Websites/);
  assert.equal(doppler.match(/Data as of/g)?.length, 2);
  // Direct over imported: the exported copies of the same reports are not shown beside the direct ones.
  assert.doesNotMatch(doppler, /11,111|from the export/);
  assert.equal(doppler.match(/Users, 30 days/g)?.length, 1);
  // Top ten queries, the other three folded.
  assert.match(doppler, /query 10<[\s\S]*<summary>Show 3 more<\/summary>[\s\S]*query 11</);
  assert.match(doppler, /Search Console is|How the site did in Google Search/);

  // Nothing pulled yet: one setup card naming what is missing, with a link to Sources; no tables or "Unavailable".
  const physics = await html("traffic", extra, { project: "physics" });
  assert.match(physics, /physics\.explained: no figures yet/);
  assert.match(physics, /Google Analytics is connected\. Figures appear after the next sync\./);
  assert.match(physics, /Search Console is not connected: enter the Search Console site\./);
  assert.match(physics, /href="\/admin\?section=integrations[^"]*"[^>]*>Open Sources/);
  assert.doesNotMatch(physics, /<table|Unavailable|bos-kpi|4,321/);
  assert.equal(physics.match(/class="bos-empty"/g)?.length, 1);

  // A pull error with nothing stored says what to do, once.
  const failing = { ...extra, web: { serviceAccount: "reader@example.iam.gserviceaccount.com", sites: [{ ...site("physics", "physics", "physics.explained"), ga4: { ...never, lastError: "ga4_no_access" }, gscSiteUrl: null, gsc: never }] } };
  const broken = await html("traffic", failing, { project: "physics" });
  assert.equal(broken.match(/Add reader@example\.iam\.gserviceaccount\.com as Viewer in GA4 property 123456789/g)?.length, 1);

  // A project with no website at all.
  assert.match(await html("traffic", extra, { project: "visapassage" }), /No website for this project/);
});

test("the project overview links to independent workspaces without mounting the editor or detail panels", async () => {
  const projects = [{ ...data.projects[0], slug: "physics", name: "Physics.explained" }];
  const page = await html("project", {
    projects,
    support: { views: { needs_reply: 8, answered: 0, closed: 0, spam: 0, all: 8 }, unread: 5, byProject: { physics: { open: 3, unread: 1 } } },
  }, { project: "physics" });
  assert.match(page, /aria-current="page">Overview/);
  for (const tab of ["accounts", "usage", "requests", "resources"]) assert.match(page, new RegExp("project=physics&amp;tab=" + tab));
  for (const section of ["blog", "support"]) assert.match(page, new RegExp('section=' + section + '[^"]*project=physics"'));
  assert.match(page, /Waiting for a reply: 3 · not opened: 1/);
  assert.doesNotMatch(page, /bos-blog-list|bos-blog-editor|bos-accs|bos-blog-content/);
  const accounts = await html("project", { projects }, { project: "physics", tab: "accounts" });
  assert.match(accounts, /tab=accounts" aria-current="page">Accounts/);
  assert.doesNotMatch(accounts, /bos-proj-hero|bos-blog-content/);
});

test("unsupported projects and readers never reach blog setup or draft loading", async () => {
  const projects = [{ ...data.projects[0], slug: "physics", name: "Physics.explained" }, ...data.projects];
  const unsupported = await html("blog", { projects }, { project: "doppler" });
  assert.match(unsupported, /unavailable for the selected project/);
  assert.doesNotMatch(unsupported, /bos-blog-content/);
  const reader = await bosStaticMarkup(createElement(AdminSection, {
    query: { ...query, section: "blog", project: "physics" }, data: { ...data, projects },
    profile: { ...profile, role: "read_only" }, canWrite: false, brokerEnabled: false, telegramConfigured: false,
  }));
  assert.match(reader, /Only owners and admins/);
  assert.doesNotMatch(reader, /bos-blog-content/);
});
