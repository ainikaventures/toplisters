/**
 * Salary periods — the single place that decides whether a pay figure is
 * hourly, daily, weekly, monthly or yearly, and whether it may be shown.
 *
 * Rule: never guess. The period comes from, in order,
 *   1. the source's own period field,
 *   2. clear wording attached to the pay in the title or description,
 *   3. otherwise it is unknown (null) and no salary is displayed.
 * Amount limits only REJECT impossible results; they never choose a period.
 *
 * Pure module (no DB, no server-only): shared by the web app, the worker,
 * scripts, tests and client components.
 */

export type SalaryPeriod = "hourly" | "daily" | "weekly" | "monthly" | "yearly";
export type SalaryPeriodSource = "source" | "text";

export const SALARY_PERIODS: readonly SalaryPeriod[] = [
  "hourly", "daily", "weekly", "monthly", "yearly",
];

export interface SalaryAmounts {
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
}

export interface SalaryInput extends SalaryAmounts {
  /** Period stated by the source itself; null when it doesn't state one. */
  salaryPeriod: SalaryPeriod | null;
  title: string;
  descriptionText: string;
  /** Resolves a bare "$" (US / CA / AU …). */
  countryCode: string | null;
}

export interface ResolvedSalary extends SalaryAmounts {
  salaryPeriod: SalaryPeriod | null;
  salaryPeriodSource: SalaryPeriodSource | null;
  /** Yearly USD equivalent — filters only, never displayed as the pay. */
  salaryAnnualUsdMin: number | null;
  salaryAnnualUsdMax: number | null;
}

// Approximate FX rates to USD (review periodically; this is for rough
// cross-country comparability, not financial accuracy).
const FX_TO_USD: Record<string, number> = {
  USD: 1, GBP: 1.27, EUR: 1.08, INR: 0.012, AUD: 0.66, CAD: 0.73, SGD: 0.74,
  CHF: 1.12, PLN: 0.25, BRL: 0.18, MXN: 0.058, ZAR: 0.054, NZD: 0.6, JPY: 0.0064,
  CNY: 0.14, AED: 0.27, SAR: 0.27, QAR: 0.27, KWD: 3.25, OMR: 2.6, BHD: 2.65,
  EGP: 0.02, JOD: 1.41, TRY: 0.026, ILS: 0.27, SEK: 0.096,
  NOK: 0.094, DKK: 0.145, HKD: 0.128, KRW: 0.00072,
};

const PERIODS_PER_YEAR: Record<SalaryPeriod, number> = {
  hourly: 2080, daily: 260, weekly: 52, monthly: 12, yearly: 1,
};

const EURO_COUNTRIES = [
  "AT", "BE", "HR", "CY", "EE", "FI", "FR", "DE", "GR", "IE", "IT", "LV", "LT",
  "LU", "MT", "NL", "PT", "SK", "SI", "ES",
];
const COUNTRY_CURRENCY: Record<string, string> = {
  GB: "GBP", US: "USD", IN: "INR", AU: "AUD", CA: "CAD", SG: "SGD", CH: "CHF",
  PL: "PLN", BR: "BRL", MX: "MXN", ZA: "ZAR", NZ: "NZD", JP: "JPY", CN: "CNY",
  AE: "AED", SA: "SAR", QA: "QAR", KW: "KWD", OM: "OMR", BH: "BHD", EG: "EGP",
  JO: "JOD", TR: "TRY", IL: "ILS", SE: "SEK", NO: "NOK", DK: "DKK", HK: "HKD",
  KR: "KRW",
  ...Object.fromEntries(EURO_COUNTRIES.map((c) => [c, "EUR"])),
};

/** Currency that salary filters are entered in for a country; USD if unknown. */
export function filterCurrency(countryCode: string | null | undefined): string {
  return COUNTRY_CURRENCY[(countryCode ?? "").toUpperCase()] ?? "USD";
}

/** Yearly USD equivalent of one amount; null if period or currency is unknown. */
export function annualUsd(
  amount: number | null,
  currency: string | null,
  period: string | null,
): number | null {
  if (amount == null || !currency || !period) return null;
  const rate = FX_TO_USD[currency.trim().toUpperCase()];
  const mult = PERIODS_PER_YEAR[period as SalaryPeriod];
  if (!rate || !mult) return null;
  return Math.round(amount * mult * rate);
}

/** A period or currency we don't know means there is no salary to show. */
export function hasKnownSalary(s: SalaryAmounts & { salaryPeriod: string | null }): boolean {
  return Boolean((s.salaryMin || s.salaryMax) && s.salaryCurrency && s.salaryPeriod);
}

// ── Limits ────────────────────────────────────────────────────────────────

const HIGH_WAGE = new Set([
  "USD", "GBP", "EUR", "AUD", "CAD", "CHF", "SGD", "NZD", "SEK", "NOK", "DKK",
  "JPY", "HKD", "KRW", "ILS",
]);
const MAX_ANNUAL_USD = 3_000_000;
const MAX_ANNUALISED_RATE_USD = 1_500_000;
/** Widest believable max/min ratio inside one advert. */
const MAX_SPREAD = 20;

function isPlausible(s: SalaryAmounts, period: SalaryPeriod): boolean {
  const { salaryMin: min, salaryMax: max, salaryCurrency: currency } = s;
  if (min != null && max != null && min > 0 && (max < min || max / min > MAX_SPREAD)) return false;
  const values = [min, max].filter((v): v is number => v != null && v > 0);
  if (values.length === 0) return false;
  // Low yearly figures can be genuine pro-rata pay (a few hours a week), so
  // the yearly floor is lower than the floor for a rate.
  const high = HIGH_WAGE.has((currency ?? "").toUpperCase());
  const floor = period === "yearly" ? (high ? 1_500 : 500) : high ? 4_000 : 400;
  const ceiling = period === "yearly" ? MAX_ANNUAL_USD : MAX_ANNUALISED_RATE_USD;
  return values.every((v) => {
    const usd = annualUsd(v, currency, period);
    // No FX rate means no limit to judge by, so nothing can be rejected.
    return usd == null || (usd >= floor && usd <= ceiling);
  });
}

// ── Reading pay out of the advert text ────────────────────────────────────

const CURRENCY_TOKENS: Record<string, string | null> = {
  "£": "GBP", "€": "EUR", "₹": "INR", "zł": "PLN",
  "us$": "USD", "ca$": "CAD", "c$": "CAD", "au$": "AUD", "a$": "AUD",
  "nz$": "NZD", "s$": "SGD", "hk$": "HKD", "r$": "BRL",
  $: null, // ambiguous: needs a trailing code or the job's country
};
const DOLLAR_COUNTRIES = new Set(["US", "CA", "AU", "NZ", "SG", "HK"]);
const CODES = Object.keys(FX_TO_USD).join("|");

const SYMBOL = String.raw`(?:(?:us|ca|au|nz|hk|c|a|s|r)?\$|[£€₹]|\b(?:${CODES})\s?)`;
const NUMBER = String.raw`\d{1,3}(?:[,.]\d{2,3})*(?:[.,]\d{1,2})?|\d+(?:\.\d{1,2})?`;
const payRe = (symbol: string) => new RegExp(
  String.raw`(${symbol})\s?((?:\d{4,}(?:\.\d{1,2})?)|(?:${NUMBER}))\s?(k\b)?` +
    String.raw`(?:\s?(?:-|–|—|to)\s?(?:${SYMBOL})?\s?((?:\d{4,}(?:\.\d{1,2})?)|(?:${NUMBER}))\s?(k\b)?)?` +
    String.raw`(?:\s?(${CODES})\b)?`,
  "gi",
);
const PAY_RE = payRe(SYMBOL);
/** Reed strips "£" from its text ("Pay: 12.71 per hour"). */
const BARE_PAY_RE = payRe(String.raw`(?<![\d.,£$€₹])`);

const UNIT_AFTER: [SalaryPeriod, RegExp][] = [
  ["hourly", /^(?:(?:per|an|a|\/)\s?(?:hour|hr)s?\b|p\s?[/.]\s?h\b|ph\b|hourly\b)/i],
  ["daily", /^(?:(?:per|a|\/)\s?day\b|p\s?[/.]\s?d\b|pd\b|daily\b)/i],
  ["weekly", /^(?:(?:per|a|\/)\s?(?:week|wk)\b|p\s?[/.]\s?w\b|pw\b|weekly\b)/i],
  ["monthly", /^(?:(?:per|a|\/)\s?(?:calendar\s)?(?:month|mo)\b|pcm\b|monthly\b)/i],
  ["yearly", /^(?:(?:per|a|\/)\s?(?:year|yr|annum)\b|p\s?\.\s?a\b|p\s?\/\s?a\b|pa\b|annually\b|yearly\b|annum\b)/i],
];
/** Words allowed between the amount and its unit: "£13 (gross) per hour". */
const FILLER_AFTER = /^[\s,()[\]]*(?:(?:gross|net|base|basic|umbrella|paye|ltd|inside ir35|outside ir35|gbp|usd|eur)[\s,()[\]]*){0,3}/i;

const UNIT_WORD: Record<string, SalaryPeriod> = {
  hourly: "hourly", hour: "hourly", daily: "daily", day: "daily", weekly: "weekly",
  week: "weekly", monthly: "monthly", month: "monthly", annual: "yearly",
  annualised: "yearly", annualized: "yearly", yearly: "yearly", year: "yearly",
};
const UNIT_WORDS = "hourly|daily|day|weekly|monthly|annual|annualised|annualized|yearly";
const PAY_NOUN = "rate|pay|wage|wages|salary|compensation|earnings";
/** "Annual base salary range:", "Day rate", "Hourly pay". */
const LABEL = new RegExp(
  String.raw`\b(${UNIT_WORDS})\s+(?:[a-z-]+\s+){0,2}?(?:${PAY_NOUN})\b`,
  "gi",
);
/** Money in a job advert that isn't the pay for the job. */
const NOT_PAY =
  /\b(?:bonus|bonuses|allowance|stipend|budget|revenue|turnover|sales|fund(?:ing)?|overtime|reimburse\w*|expenses?|commission|equity|voucher|contribution|referral|invest\w*|valued?|saving|savings|deposit|fee|fees|bursary|portfolio|market|sign-?on|welcome|retention|averag\w*|insurance|fertility|hra|hsa|fsa|401k?|pension|tuition|education|training|learning|development|wellness|wellbeing|gym|childcare|relocation|per diem|perks?|benefits?|match(?:ing)?|donation|equipment|home office|travel)\b/i;
/** "Up to £X a year" is as often a perk as pay, so it needs one of these. */
const PAY_WORD = /\b(?:pay|paid|salary|salaries|wages?|earn\w*|rate|compensation|package|remuneration)\b/i;

export interface PayStatement {
  min: number | null;
  max: number | null;
  currency: string | null;
  period: SalaryPeriod;
}

function parseNumber(raw: string, k: boolean): number {
  let s = raw;
  // A final separator followed by 1–2 digits is a decimal point; every other
  // separator groups thousands ("45.000" and "45,000" are both 45000).
  const dec = /[.,](\d{1,2})$/.exec(s);
  const fraction = dec ? `.${dec[1]}` : "";
  if (dec) s = s.slice(0, -dec[0].length);
  return Number(s.replace(/[.,]/g, "") + fraction) * (k ? 1000 : 1);
}

function lastLabel(text: string): SalaryPeriod | null {
  let found: { period: SalaryPeriod; end: number } | null = null;
  for (const m of text.matchAll(LABEL)) {
    found = { period: UNIT_WORD[m[1].toLowerCase()], end: m.index! + m[0].length };
  }
  // Another figure between label and amount means the label isn't for this one.
  if (!found || /\d/.test(text.slice(found.end))) return null;
  return found.period;
}

/**
 * Every "amount + period" statement about pay in a piece of advert text.
 * `bare` also reads numbers without a currency symbol; those are only safe to
 * use when checked against an amount the source sent.
 */
export function findPayStatements(
  text: string,
  countryCode: string | null,
  bare = false,
): PayStatement[] {
  const clean = text.replace(/[\u00a0\s]+/g, " ");
  const out: PayStatement[] = [];
  for (const m of clean.matchAll(bare ? BARE_PAY_RE : PAY_RE)) {
    const start = m.index!;
    const rest = clean.slice(start + m[0].length, start + m[0].length + 90);
    // "$20M", "$100bn", or a number we only partly matched.
    if (/^\s?(?:m|mm|mn|bn?|million|billion|trillion|lakhs?|lpa|crores?|cr)\b/i.test(rest)) continue;
    if (/^[\d%]|^[.,]\d/.test(rest)) continue;

    const before = clean.slice(Math.max(0, start - 70), start).split(/[!?;•]|\.\s/).pop() ?? "";
    const after = rest.replace(FILLER_AFTER, "");
    let period: SalaryPeriod | null = null;
    let tail = rest;
    for (const [p, re] of UNIT_AFTER) {
      const hit = re.exec(after);
      if (hit) {
        period = p;
        tail = after.slice(hit[0].length);
        break;
      }
    }
    period ??= lastLabel(before);
    if (!period) continue;

    // "bonus of £500 per month" / "£500 per month car allowance" — but keep
    // "£40,000 per year plus bonus".
    if (NOT_PAY.test(before.slice(-45))) continue;
    const next = tail.split(/[.,;()!?+&•|]|\b(?:plus|and|with|depending)\b/i)[0].slice(0, 35);
    if (NOT_PAY.test(next)) continue;

    const secondK = Boolean(m[5]);
    const a = parseNumber(m[2], Boolean(m[3]));
    const b = m[4] ? parseNumber(m[4], secondK) : null;
    // "£52-£65k": the K applies to both ends.
    const first = b != null && secondK && !m[3] && a < 1000 ? a * 1000 : a;
    const upTo = /\b(?:up to|max(?:imum)?(?: of)?)\s*$/i.test(before);
    if (upTo && b == null && !["hourly", "daily"].includes(period) && !PAY_WORD.test(before)) continue;
    const from = /\b(?:from|starting (?:at|from)|min(?:imum)?(?: of)?)\s*$/i.test(before);

    const token = m[1].trim().toLowerCase();
    const country = (countryCode ?? "").toUpperCase();
    const currency =
      m[6]?.toUpperCase() ??
      (token === ""
        ? null
        : token === "$"
        ? DOLLAR_COUNTRIES.has(country) ? COUNTRY_CURRENCY[country] : null
        : CURRENCY_TOKENS[token] ?? token.toUpperCase());

    out.push({
      min: upTo && b == null ? null : first,
      max: b ?? (from ? null : first),
      currency,
      period,
    });
  }
  return out;
}

/** "Hourly pay" / "day rate" without an amount; null if absent or mixed. */
function periodFromWording(title: string, description: string): SalaryPeriod | null {
  const periods = new Set<SalaryPeriod>();
  for (const m of `${title}. ${description}`.replace(/\s+/g, " ").matchAll(LABEL)) {
    periods.add(UNIT_WORD[m[1].toLowerCase()]);
  }
  for (const m of title.matchAll(/(?:per|\/)\s?(hour|day|week|month|year)\b/gi)) {
    periods.add(UNIT_WORD[m[1].toLowerCase()]);
  }
  if (/\bp\/h\b/i.test(title)) periods.add("hourly");
  return periods.size === 1 ? [...periods][0] : null;
}

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, b * 0.01);

function statementMatches(p: PayStatement, s: SalaryAmounts): boolean {
  if (p.currency && s.salaryCurrency && p.currency !== s.salaryCurrency) return false;
  const stated = [p.min, p.max].filter((v): v is number => v != null);
  const given = [s.salaryMin, s.salaryMax].filter((v): v is number => v != null && v > 0);
  return given.length > 0 && given.every((g) => stated.some((v) => close(v, g)));
}

// ── Decision ──────────────────────────────────────────────────────────────

/** Normalise + attach the filter equivalents. */
function finish(
  s: SalaryAmounts,
  period: SalaryPeriod | null,
  periodSource: SalaryPeriodSource | null,
): ResolvedSalary {
  const ok = period != null && Boolean(s.salaryCurrency) && isPlausible(s, period);
  const known = ok ? period : null;
  const lo = s.salaryMin ?? s.salaryMax;
  const hi = s.salaryMax ?? s.salaryMin;
  return {
    ...s,
    salaryPeriod: known,
    salaryPeriodSource: known ? periodSource : null,
    salaryAnnualUsdMin: annualUsd(lo, s.salaryCurrency, known),
    salaryAnnualUsdMax: annualUsd(hi, s.salaryCurrency, known),
  };
}

/**
 * Decide the salary to store for one job. When the period can't be
 * established the source's amounts are kept but the period is null, and every
 * surface treats that as "no salary".
 */
export function resolveSalary(input: SalaryInput): ResolvedSalary {
  const money = (n: number | null) =>
    n != null && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
  const given: SalaryAmounts = {
    salaryMin: money(input.salaryMin),
    salaryMax: money(input.salaryMax),
    salaryCurrency: input.salaryCurrency?.trim().toUpperCase() || null,
  };
  const hasAmount = given.salaryMin != null || given.salaryMax != null;
  if (!hasAmount) given.salaryCurrency = null;

  // 1. The source says so.
  if (hasAmount && input.salaryPeriod) return finish(given, input.salaryPeriod, "source");

  // 2. The advert says so.
  const text = `${input.title}. ${input.descriptionText}`;
  const statements = findPayStatements(text, input.countryCode);
  if (hasAmount) {
    const periods = new Set(
      [...statements, ...findPayStatements(text, input.countryCode, true)].filter((p) => statementMatches(p, given)).map((p) => p.period),
    );
    if (periods.size === 1) return finish(given, [...periods][0], "text");
    if (periods.size > 1) return finish(given, null, null);
  }

  // The advert states its pay exactly once, so show that figure. If the source
  // also sent a figure (Adzuna annualises some), the two must roughly agree.
  const distinct = new Map(
    statements
      .filter((p) => p.currency)
      .map((p) => [`${p.min}|${p.max}|${p.currency}|${p.period}`, p]),
  );
  if (distinct.size === 1 && statements.every((p) => p.currency)) {
    const [p] = distinct.values();
    const stated = finish(
      { salaryMin: money(p.min), salaryMax: money(p.max), salaryCurrency: p.currency },
      p.period,
      "text",
    );
    if (stated.salaryPeriod && (!hasAmount || agreesWithAnnual(stated, given))) return stated;
  }

  if (hasAmount && statements.length === 0) {
    return finish(given, periodFromWording(input.title, input.descriptionText), "text");
  }
  return finish(given, null, null);
}

/** Source figure read as yearly overlaps the stated pay, give or take 30%. */
function agreesWithAnnual(stated: ResolvedSalary, given: SalaryAmounts): boolean {
  const lo = annualUsd(given.salaryMin ?? given.salaryMax, given.salaryCurrency, "yearly");
  const hi = annualUsd(given.salaryMax ?? given.salaryMin, given.salaryCurrency, "yearly");
  if (lo == null || hi == null) return false;
  return stated.salaryAnnualUsdMax! >= lo * 0.7 && stated.salaryAnnualUsdMin! <= hi * 1.3;
}
