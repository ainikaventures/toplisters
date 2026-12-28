/** Reasons on the "Report wrong visa information" form. */
export const VISA_REPORT_REASONS: Record<string, string> = {
  not_sponsored: "It says sponsorship is offered, but it isn't",
  is_sponsored: "Sponsorship is offered, but the page doesn't say so",
  not_licensed: "The employer isn't a licensed sponsor",
  other: "Something else",
};
