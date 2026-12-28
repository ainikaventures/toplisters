const WHY: Record<string, string> = {
  age: "We take jobs down after 60 days.",
  closed: "The advert is no longer on the company's job board.",
  closing_date: "The closing date has passed.",
  not_seen: "We haven't seen this advert at its source for 30 days.",
};

/** Takes the place of the Apply button on an archived job. */
export function ArchivedNotice({ reason }: { reason: string | null }) {
  return (
    <div role="status" className="w-full rounded-lg border border-foreground/20 bg-muted px-4 py-3 text-sm">
      <p className="font-semibold text-foreground">No longer accepting applications</p>
      {reason && WHY[reason] ? <p className="mt-1 text-foreground/75">{WHY[reason]}</p> : null}
    </div>
  );
}
