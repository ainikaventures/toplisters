/** Takes the place of the Apply button on a job that has closed. */
export function ClosedNotice() {
  return (
    <p role="status" className="w-full rounded-lg border border-foreground/20 bg-muted px-4 py-3 text-sm font-semibold text-foreground">
      No longer accepting applications
    </p>
  );
}
