import { prisma } from "@/lib/db";
import { findUnclearVisaSentences } from "./visa";

export interface UnclearPhrase {
  sentence: string;
  count: number;
  company: string;
  jobId: string;
}

/**
 * Adverts that mention visas or sponsorship in words the rules can't read,
 * grouped by sentence. Run now and then; add common ones to visa.ts + tests.
 */
export async function sweepVisaPhrases(limit = 3000): Promise<{ scanned: number; phrases: UnclearPhrase[] }> {
  const jobs = await prisma.job.findMany({
    where: {
      isActive: true,
      visaSponsorship: null,
      visaConditional: false,
      OR: [
        { descriptionText: { contains: "visa", mode: "insensitive" } },
        { descriptionText: { contains: "sponsorship", mode: "insensitive" } },
        { descriptionText: { contains: "right to work", mode: "insensitive" } },
      ],
    },
    orderBy: { postedDate: "desc" },
    take: limit,
    select: { id: true, companyName: true, descriptionText: true },
  });
  const groups = new Map<string, UnclearPhrase>();
  for (const j of jobs) {
    for (const sentence of findUnclearVisaSentences(j.descriptionText)) {
      const key = sentence.toLowerCase().replace(/\d+/g, "#").slice(0, 160);
      const g = groups.get(key);
      if (g) g.count++;
      else groups.set(key, { sentence: sentence.slice(0, 300), count: 1, company: j.companyName, jobId: j.id });
    }
  }
  return { scanned: jobs.length, phrases: [...groups.values()].sort((a, b) => b.count - a.count) };
}
