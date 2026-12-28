import type { Job } from "@/lib/generated/prisma/client";
import type { VisaDetail } from "@/lib/classify/visa";
import { CLAIM_LABEL, countryBadge, restrictedLabel, showLicence } from "@/lib/classify/visa-labels";
import { CountryBadge } from "@/app/_components/VisaLabels";
import { ReportVisa } from "./ReportVisa";

const TONE: Record<string, string> = {
  offered: "text-emerald-800 dark:text-emerald-300",
  conditional: "text-amber-900 dark:text-amber-200",
  refused: "text-red-800 dark:text-red-300",
  rightToWork: "text-red-800 dark:text-red-300",
};

/**
 * Three separate claims, kept apart: what the advert says (with its sentence),
 * whether the employer holds a licence, and general country information.
 */
export function VisaPanel({ job, visa }: { job: Job; visa: VisaDetail }) {
  const { claim } = visa;
  const restricted = restrictedLabel(job, claim);
  const licence = showLicence(job, claim);
  const badge = countryBadge(job, claim);

  return (
    <section
      aria-labelledby="visa-heading"
      className="mt-8 rounded-xl border border-foreground/10 bg-muted/40 p-4 text-sm"
    >
      <h2 id="visa-heading" className="text-xs font-medium uppercase tracking-wider text-foreground/60">
        Visa information
      </h2>

      {claim === "unknown" ? (
        <p className="mt-2">{restricted ?? "This advert doesn't clearly say whether sponsorship is offered."}</p>
      ) : (
        <>
          <p className={`mt-2 font-semibold ${TONE[claim]}`}>{CLAIM_LABEL[claim]}</p>
          <p className="mt-1 text-foreground/80">
            From the advert:{" "}
            <q cite={job.applyUrl}>{visa.evidence[0]}</q>
          </p>
        </>
      )}

      {licence ? (
        <p className="mt-3 border-t border-foreground/10 pt-3">
          <span className="font-medium">{job.companyName} matches a name on the UK register of licensed sponsors.</span>{" "}
          {claim === "offered" ? null : (
            <span className="text-foreground/70">This does not mean this job is sponsored. Ask the employer.</span>
          )}
        </p>
      ) : null}

      {badge ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-foreground/10 pt-3">
          <CountryBadge pathway={badge} countryCode={job.countryCode} />
          <span className="text-foreground/70">
            {licence
              ? "A visa route this employer is licensed for."
              : `General information about ${badge.country}, not about this job.`}
          </span>
        </div>
      ) : null}

      <ReportVisa jobId={job.id} />
    </section>
  );
}
