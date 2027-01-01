import { jobCountry } from "@/lib/format";
import flags from "@/lib/flags.json";

const FLAGS = new Set(flags);

/** Where the job is: flag and country. Flags are served from /public/flags,
 *  because Windows shows flag emoji as two letters. */
export function LocationBadge({ countryCode, locationText }: { countryCode: string; locationText: string }) {
  const code = countryCode.trim().toLowerCase();
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-foreground/15 bg-muted px-2 py-0.5 text-xs font-medium text-foreground/80">
      {FLAGS.has(code) ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/flags/${code}.png`}
          alt=""
          width={18}
          height={12}
          loading="lazy"
          className="h-3 w-[18px] shrink-0 rounded-[2px] object-cover ring-1 ring-foreground/10"
        />
      ) : (
        <span aria-hidden>🌍</span>
      )}
      {jobCountry({ countryCode, locationText })}
    </span>
  );
}
