/** Words that say little about what the job is. */
const NOISE = new Set(
  ("a an and at for from in of on or the to with senior junior lead staff principal head chief graduate trainee intern " +
    "full part time permanent temporary contract fixed term remote hybrid onsite uk new i ii iii iv").split(" "),
);

/** The words in a title that describe the work. */
export function titleWords(title: string): string[] {
  const all = title.toLowerCase().split(/[^\p{L}\p{N}+#]+/u);
  return [...new Set(all.filter((w) => w.length > 1 && !NOISE.has(w) && !/^\d+$/.test(w)).map((w) => w.replace(/(?<=[^s]{3})s$/, "")))];
}

/** 0–1: how much two titles describe the same work. */
export function titleScore(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const shared = a.filter((w) => b.includes(w)).length;
  return (2 * shared) / (a.length + b.length);
}
