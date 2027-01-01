import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  title: "Terms of use",
  description:
    "The terms for searching jobs, posting a job and using alerts on Toplisters.xyz. Plain language.",
  alternates: { canonical: `${SITE_URL}/terms` },
};

function Email() {
  return (
    <a href="mailto:hello@toplisters.xyz" className="underline underline-offset-2">
      hello@toplisters.xyz
    </a>
  );
}

export default function TermsPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />
      <main className="mx-auto w-full max-w-2xl flex-1 px-6 py-16">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Terms of use</h1>
        <p className="mt-2 text-sm text-foreground/70">Last updated: 2026-12-28</p>

        <h2 className="mt-10 text-lg font-semibold">In short</h2>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm leading-relaxed text-foreground/80">
          <li>Toplisters is free to use. You can search jobs without an account.</li>
          <li>We link to jobs posted by employers and job sites. We are not the employer or a recruitment agency.</li>
          <li>Check the pay, visa and closing details with the employer before you apply.</li>
          <li>Never pay anyone to apply for a job you found here.</li>
        </ul>
        <h2 className="mt-10 text-lg font-semibold">Who we are</h2>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          Toplisters.xyz (&quot;we&quot;, &quot;us&quot;) is a product by Ainika, developed by Lyrava. You can reach us at <Email />.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          By using the website, the email alerts, the Telegram bot or the API, you agree to these terms. If you don&apos;t agree, please don&apos;t use them.
        </p>
        <h2 className="mt-10 text-lg font-semibold">Looking for a job</h2>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          <strong>Where the jobs come from.</strong> Most jobs come from employers&apos; own job boards and from other job sites. A few are posted here directly. Each job page names its source. When you select Apply, you leave Toplisters and apply on the employer&apos;s or the other site&apos;s page, under their terms.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          <strong>We are not part of the hiring process.</strong> We don&apos;t employ you, represent you or pass on applications. We can&apos;t promise that a job is still open or that you will hear back.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          <strong>Job details can be wrong or out of date.</strong> We show what the advert says and remove old adverts, but some jobs may have closed already. Employers change adverts without telling us, so the original advert is the one to rely on.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          <strong>Visa information is a guide, not advice.</strong> We say a job offers sponsorship only when the advert&apos;s own wording says so. A company on the UK register of licensed sponsors is able to sponsor workers. That doesn&apos;t mean it will sponsor this job. Visa rules change, so check the official government site, and ask a qualified adviser if you need advice about your own case.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          <strong>Stay safe.</strong> A real employer won&apos;t ask you to pay for an interview, a job offer or a certificate of sponsorship. If a job looks false or unsafe, tell us at <Email />.
        </p>
        <h2 className="mt-10 text-lg font-semibold">Posting a job</h2>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          Posting is free. After you confirm your email address, we review the job before it goes live. We can refuse a job, or remove it later, if it breaks these terms.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          When you post a job, you confirm that:
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm leading-relaxed text-foreground/80">
          <li>it is a real, open job and you are allowed to advertise it;</li>
          <li>the pay, location, job type and visa details are true;</li>
          <li>it doesn&apos;t ask applicants for money;</li>
          <li>it follows the law where the job is based, including the law on discrimination and minimum pay;</li>
          <li>you have the right to use the text you send us.</li>
        </ul>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          You keep ownership of your advert. You allow us to show it on Toplisters and to share it in our email alerts, social media posts, Telegram channel and bot, and API, for free, while it is live. We can keep the page after it closes, marked as closed.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          We can take your job down once it is old. To remove or correct it, email us from the address you used to post it.
        </p>
        <h2 className="mt-10 text-lg font-semibold">Email alerts and Telegram</h2>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          You choose to receive email alerts, and every alert has a link to stop them. The Telegram bot limits how many searches you can make. We can block accounts that send automated searches.
        </p>
        <h2 className="mt-10 text-lg font-semibold">Fair use</h2>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          Please don&apos;t:
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm leading-relaxed text-foreground/80">
          <li>copy jobs from Toplisters in bulk, or use bots or scrapers on the site or the Telegram bot. Search engines may index our public pages, and holders of an API key may use the API within its limits;</li>
          <li>try to break, overload or get around the security of the site;</li>
          <li>post false jobs, spam, or anything illegal;</li>
          <li>use other people&apos;s details from adverts for anything except applying for the job.</li>
        </ul>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          We can limit or block access for anyone who does.
        </p>
        <h2 className="mt-10 text-lg font-semibold">Who owns what</h2>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          The Toplisters name, design and code belong to us or our licensors. Job adverts, company names and logos belong to their owners. We show them so people can find the jobs, and showing them doesn&apos;t mean the company is a partner of ours.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          If you own something on the site and want it corrected or removed, email <Email /> with a link to the page.
        </p>
        <h2 className="mt-10 text-lg font-semibold">If something goes wrong</h2>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          We work to keep Toplisters accurate and online, but we can&apos;t promise that it will always be available or free of mistakes.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          Nothing in these terms limits our responsibility for death or injury caused by our negligence, for fraud, or for anything else the law doesn&apos;t allow us to limit. If you are a consumer, you keep all your legal rights.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          Apart from that, we aren&apos;t responsible for:
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm leading-relaxed text-foreground/80">
          <li>what employers and other sites do, or what their adverts say;</li>
          <li>losses from relying on a job advert or on visa information without checking it;</li>
          <li>business losses, such as lost profit.</li>
        </ul>
        <h2 className="mt-10 text-lg font-semibold">Privacy</h2>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          Our <Link href="/privacy" className="underline underline-offset-2">privacy notice</Link> explains what we collect and why.
        </p>
        <h2 className="mt-10 text-lg font-semibold">Changes to these terms</h2>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          We can update these terms. The date at the top shows when they last changed. If a change matters to people with an email alert or a live job, we will email them.
        </p>
        <h2 className="mt-10 text-lg font-semibold">Contact</h2>
        <p className="mt-3 text-sm leading-relaxed text-foreground/80">
          <Email />
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
