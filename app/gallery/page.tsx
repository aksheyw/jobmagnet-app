import type { Metadata } from "next";
import Link from "next/link";
import { DUOLINGO_EXAMPLE, GALLERY_CARDS } from "@/lib/examples";
import { PortfolioRender } from "@/components/portfolio/PortfolioRender";
import { Wordmark } from "@/components/brand/BrandMark";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Brand gallery — JobMagnet",
  description:
    "One candidate, eight companies. JobMagnet tailors each portfolio to the role and renders it in that employer's real brand — colors, type, and mood, automatically.",
};

// The one gallery card that is a stored, real generation and so has a full
// editor page behind it. The other seven are illustrative and have no page.
const FULL_SITE_HREF = `/edit/${DUOLINGO_EXAMPLE.short_id}`;
const REPO_HREF = "https://github.com/aksheyw/jobmagnet-app";

export default function GalleryPage() {
  return (
    <main className="min-h-dvh bg-slate-100">
      <nav className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur sm:px-6">
        <Link href="/" aria-label="JobMagnet home">
          <Wordmark size="md" />
        </Link>
        <div className="flex items-center gap-4">
          <Link
            href="/#how-it-works"
            className="hidden text-sm text-slate-500 transition-colors hover:text-slate-800 sm:inline"
          >
            How it works
          </Link>
          <a
            href={REPO_HREF}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden text-sm text-slate-500 transition-colors hover:text-slate-800 sm:inline"
          >
            Code on GitHub
          </a>
          <Link href="/start" className={cn(buttonVariants({ size: "sm" }))}>
            Try it free &rarr;
          </Link>
        </div>
      </nav>

      <header className="mx-auto max-w-3xl px-6 py-14 text-center">
        <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-indigo-600">
          Brand gallery
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          One candidate. Eight company brands.
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-slate-600">
          Every portfolio below uses the same real career history — only the
          target company changes. JobMagnet tailors the framing to the role and
          matches each employer&apos;s colors, type, and mood automatically.
          Duolingo is a real generation; the rest are illustrative.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link href={FULL_SITE_HREF} className={cn(buttonVariants())}>
            Open the real Duolingo site &rarr;
          </Link>
          <Link
            href="/start"
            className={cn(buttonVariants({ variant: "outline" }))}
          >
            Make one for your job
          </Link>
        </div>
      </header>

      <div className="space-y-10 pb-16">
        {GALLERY_CARDS.map(({ generation, moodLabel }) => {
          const isRealGeneration =
            generation.short_id === DUOLINGO_EXAMPLE.short_id;
          return (
            <section
              key={generation.short_id}
              className="mx-auto max-w-5xl px-4"
            >
              <div className="mb-3 flex items-center justify-between gap-3 px-1">
                <h2 className="text-sm font-semibold text-slate-700">
                  {generation.job_context.company_name}
                  <span className="ml-2 font-normal text-slate-500">
                    {generation.job_context.company_domain}
                  </span>
                </h2>
                <div className="flex items-center gap-3">
                  {isRealGeneration && (
                    <Link
                      href={FULL_SITE_HREF}
                      className="hidden whitespace-nowrap text-xs font-medium text-indigo-600 hover:text-indigo-700 sm:inline"
                    >
                      Open full site &rarr;
                    </Link>
                  )}
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-slate-200">
                    {moodLabel}
                  </span>
                </div>
              </div>
              <div className="overflow-hidden rounded-2xl ring-1 ring-slate-200 shadow-sm">
                <PortfolioRender
                  generation={generation}
                  showInfoBadge={false}
                  headingLevel={2}
                />
              </div>
            </section>
          );
        })}
      </div>

      <footer className="border-t border-slate-200 bg-white px-6 py-12 text-center">
        <h2 className="text-xl font-bold tracking-tight text-slate-900">
          Same resume. Your target company&apos;s brand.
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">
          Paste your profile and a job link. Five agents build the site in
          about two minutes.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link href="/start" className={cn(buttonVariants())}>
            Try it free &rarr;
          </Link>
          <a
            href={REPO_HREF}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(buttonVariants({ variant: "outline" }))}
          >
            Read the code
          </a>
        </div>
      </footer>
    </main>
  );
}
