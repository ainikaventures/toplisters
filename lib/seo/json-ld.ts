/** JSON for a <script> tag. Escapes "<", so a job title can't close the tag. */
export function jsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
