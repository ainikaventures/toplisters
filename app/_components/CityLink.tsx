import Link from "next/link";
import { cityJobsPath } from "@/lib/locations";

/** A job's city, linking to every job there. */
export function CityLink({ city, countryCode, className = "" }: { city: string; countryCode: string; className?: string }) {
  const href = cityJobsPath(city, countryCode);
  if (!href) return <span className={className}>{city}</span>;
  return (
    <Link href={href} title={`All jobs in ${city}`} prefetch={false} className={`underline underline-offset-2 hover:text-foreground ${className}`}>
      {city}
    </Link>
  );
}
