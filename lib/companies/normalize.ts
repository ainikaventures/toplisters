const STRIP =
  /\b(ltd|limited|plc|llp|llc|inc|incorporated|corp|corporation|co|company|group|holdings?|pvt|private|technologies|technology|solutions|systems|labs|software|india|global|international|the)\b/g;

export function normalizeCompany(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(STRIP, " ")
    .replace(/\s+/g, " ")
    .trim();
}
