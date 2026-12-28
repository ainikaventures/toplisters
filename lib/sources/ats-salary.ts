import type { SalaryAmounts, SalaryPeriod } from "@/lib/salary";

/**
 * Pay published as structured fields by employers' own hiring systems.
 * salaryPeriod is set only when the payload states one; anything else is left
 * for resolveSalary() to settle from the advert text.
 */
export type SourceSalary = SalaryAmounts & { salaryPeriod: SalaryPeriod | null };

const NONE: SourceSalary = {
  salaryMin: null, salaryMax: null, salaryCurrency: null, salaryPeriod: null,
};

const UNIT: Record<string, SalaryPeriod> = {
  hour: "hourly", day: "daily", week: "weekly", month: "monthly", year: "yearly",
};

interface AshbyComponent {
  compensationType?: string;
  interval?: string;
  currencyCode?: string | null;
  minValue?: number | null;
  maxValue?: number | null;
}

/** Ashby: base salary only — bonus, commission and equity are separate rows. */
export function ashbySalary(components: AshbyComponent[] | undefined): SourceSalary {
  const salaries = (components ?? []).filter(
    (c) => c.compensationType === "Salary" && (c.minValue || c.maxValue),
  );
  if (salaries.length !== 1) return NONE;
  const [c] = salaries;
  // "1 YEAR" / "1 HOUR"; other multiples ("2 WEEK") have no equivalent here.
  const unit = /^1 (HOUR|DAY|WEEK|MONTH|YEAR)$/.exec(c.interval ?? "")?.[1];
  return {
    salaryMin: c.minValue ?? null,
    salaryMax: c.maxValue ?? null,
    salaryCurrency: c.currencyCode ?? null,
    salaryPeriod: unit ? UNIT[unit.toLowerCase()] : null,
  };
}

interface LeverRange {
  min?: number;
  max?: number;
  currency?: string;
  interval?: string;
}

/** Lever: interval is "per-year-salary", "per-hour-wage", … */
export function leverSalary(range: LeverRange | undefined): SourceSalary {
  if (!range || (!range.min && !range.max)) return NONE;
  const unit = /^per-(hour|day|week|month|year)-/.exec(range.interval ?? "")?.[1];
  return {
    salaryMin: range.min ?? null,
    salaryMax: range.max ?? null,
    salaryCurrency: range.currency ?? null,
    salaryPeriod: unit ? UNIT[unit] : null,
  };
}

export interface GreenhousePayRange {
  min_cents?: number;
  max_cents?: number;
  currency_type?: string;
  title?: string;
}

// `*_cents` is ambiguous for currencies without a minor unit.
const NO_MINOR_UNIT = new Set(["JPY", "KRW", "VND", "CLP", "ISK"]);

/** Greenhouse: used only when there is one range; several mean pay varies by
 *  location and we can't tell which applies. */
export function greenhouseSalary(ranges: GreenhousePayRange[] | undefined): SourceSalary {
  if (ranges?.length !== 1) return NONE;
  const [r] = ranges;
  if ((!r.min_cents && !r.max_cents) || NO_MINOR_UNIT.has(r.currency_type ?? "")) return NONE;
  const title = r.title ?? "";
  const yearly = /\b(annual|annually|yearly|per year|per annum)\b/i.test(title);
  const hourly = /\b(hourly|per hour)\b/i.test(title);
  return {
    salaryMin: r.min_cents ? r.min_cents / 100 : null,
    salaryMax: r.max_cents ? r.max_cents / 100 : null,
    salaryCurrency: r.currency_type ?? null,
    salaryPeriod: yearly === hourly ? null : yearly ? "yearly" : "hourly",
  };
}
