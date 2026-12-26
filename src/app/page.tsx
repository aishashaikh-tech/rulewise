import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Basic business profile",
    description:
      "Start with minimal business context kept scoped to what is needed for regulatory matching — no sensitive filings or credentials uploaded.",
    tag: "Privacy-first",
  },
  {
    step: "02",
    title: "Official update discovery",
    description:
      "Server-side discovery routes locate relevant Indian regulatory publications once the organiser endpoint contract is wired in.",
    tag: "POST /api/find",
  },
  {
    step: "03",
    title: "Evidence & version compare",
    description:
      "Retrieve primary source evidence and inspect changes across versions side by side where earlier documents are available.",
    tag: "POST /api/inspect · /open",
  },
  {
    step: "04",
    title: "Human-reviewed impact brief",
    description:
      "Synthesise concise operational takeaways with clear citations, explicitly staged for human review before any action is taken.",
    tag: "Human-in-the-loop",
  },
];

const ARCHITECTURE_PILLARS = [
  {
    title: "Server-side secrets only",
    description:
      "All external API calls and credentials live strictly inside Next.js server route handlers. No keys are exposed to the browser bundle.",
  },
  {
    title: "Minimal data footprint",
    description:
      "No database, user login, or document upload pipeline in this MVP shell. Only essential profile context is used for matching.",
  },
  {
    title: "Spec-exact integrations",
    description:
      "Route placeholders for /api/find, /api/inspect, and /api/open stay intentionally unimplemented until exact organiser schemas arrive.",
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <BrandLogo />
          <nav
            aria-label="Primary"
            className="hidden items-center gap-7 text-sm font-medium text-muted md:flex"
          >
            <a
              href="#workflow"
              className="transition-colors hover:text-foreground"
            >
              Workflow
            </a>
            <a
              href="#privacy"
              className="transition-colors hover:text-foreground"
            >
              Privacy
            </a>
            <a
              href="#endpoints"
              className="transition-colors hover:text-foreground"
            >
              API Status
            </a>
          </nav>
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex h-9 items-center justify-center rounded-lg bg-foreground px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Open Dashboard
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-border bg-white">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,#ccfbf1_0%,transparent_45%)] opacity-60"
          />
          <div className="relative mx-auto grid max-w-6xl gap-12 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-12 lg:items-center lg:gap-10 lg:px-8">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-accent-soft px-3 py-1 text-xs font-medium text-accent">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                Privacy-first regulatory intelligence for Indian SMEs
              </div>
              <h1 className="mt-6 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-[3.25rem] lg:leading-[1.08]">
                Track official updates. Verify the evidence. Review before you
                act.
              </h1>
              <p className="mt-5 max-w-2xl text-base leading-7 text-muted sm:text-lg">
                RULEWISE turns a minimal business profile into grounded
                regulatory awareness — discovering official updates, inspecting
                evidence, comparing versions where available, and preparing a
                clear impact brief for human sign-off.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Link
                  href="/dashboard"
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-accent px-5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Open Dashboard Shell
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M5 12H19M19 12L13 6M19 12L13 18"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </Link>
                <a
                  href="#workflow"
                  className="inline-flex h-11 items-center justify-center rounded-lg border border-border bg-white px-5 text-sm font-medium text-foreground transition-colors hover:bg-slate-50"
                >
                  How it works
                </a>
              </div>
              <dl className="mt-10 grid max-w-lg grid-cols-3 gap-6 border-t border-border pt-6 text-sm">
                <div>
                  <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">
                    API Keys
                  </dt>
                  <dd className="mt-1 font-medium text-foreground">
                    Server-side
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">
                    Storage
                  </dt>
                  <dd className="mt-1 font-medium text-foreground">
                    No database
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] uppercase tracking-wider text-muted">
                    Decisions
                  </dt>
                  <dd className="mt-1 font-medium text-foreground">
                    Human review
                  </dd>
                </div>
              </dl>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-border bg-background p-5 shadow-sm">
                <div className="flex items-center justify-between border-b border-border pb-4">
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-wider text-muted">
                      MVP Pipeline Status
                    </p>
                    <h2 className="mt-0.5 text-sm font-semibold text-foreground">
                      End-to-end engine active
                    </h2>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-accent-soft px-2.5 py-0.5 font-mono text-[11px] font-medium text-accent">
                    Live (:8787)
                  </span>
                </div>

                <ul className="mt-4 space-y-2.5">
                  {[
                    {
                      label: "POST /api/find",
                      detail: "You.com + official source discovery",
                      status: "Live",
                    },
                    {
                      label: "POST /api/inspect",
                      detail: "Sections, tables, charts & warnings",
                      status: "Live",
                    },
                    {
                      label: "POST /api/open",
                      detail: "Exact evidence slice retrieval",
                      status: "Live",
                    },
                    {
                      label: "Impact Brief UI",
                      detail: "Human review workspace",
                      status: "Ready",
                    },
                  ].map((item) => (
                    <li
                      key={item.label}
                      className="flex items-center justify-between gap-3 rounded-xl border border-border bg-white px-3.5 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-mono text-xs font-medium text-foreground">
                          {item.label}
                        </p>
                        <p className="truncate text-xs text-muted">
                          {item.detail}
                        </p>
                      </div>
                      <span
                        className={
                          item.status === "Ready"
                            ? "shrink-0 rounded-md border border-teal-200 bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-medium text-accent"
                            : "shrink-0 rounded-md border border-border bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-medium text-muted"
                        }
                      >
                        {item.status}
                      </span>
                    </li>
                  ))}
                </ul>

                <p className="mt-4 text-xs leading-5 text-muted">
                  Next.js API routes proxy server-side to the standalone{" "}
                  <code className="font-mono text-[11px] text-foreground">
                    agent-search/1
                  </code>{" "}
                  engine on port 8787 with zero client-side secrets.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Workflow */}
        <section
          id="workflow"
          className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8"
        >
          <div className="max-w-2xl">
            <p className="font-mono text-xs font-medium uppercase tracking-wider text-accent">
              Workflow
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              From business profile to evidence-backed brief
            </h2>
            <p className="mt-3 text-sm leading-6 text-muted sm:text-base">
              Built as a transparent four-stage review flow designed for clarity
              and verifiability in a 12-hour hackathon MVP.
            </p>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {WORKFLOW_STEPS.map((item) => (
              <div
                key={item.step}
                className="flex flex-col rounded-2xl border border-border bg-white p-5 transition-colors hover:border-slate-300"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-accent">
                    {item.step}
                  </span>
                  <span className="rounded-md border border-border bg-background px-2 py-0.5 font-mono text-[10px] font-medium text-muted">
                    {item.tag}
                  </span>
                </div>
                <h3 className="mt-4 text-base font-semibold text-foreground">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-muted">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Privacy & Architecture */}
        <section
          id="privacy"
          className="border-y border-border bg-white"
        >
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
            <div className="max-w-2xl">
              <p className="font-mono text-xs font-medium uppercase tracking-wider text-accent">
                Privacy & Architecture
              </p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                Lean foundations, zero unnecessary exposure
              </h2>
            </div>

            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {ARCHITECTURE_PILLARS.map((pillar) => (
                <div
                  key={pillar.title}
                  className="rounded-2xl border border-border bg-background p-6"
                >
                  <h3 className="text-base font-semibold text-foreground">
                    {pillar.title}
                  </h3>
                  <p className="mt-2.5 text-sm leading-6 text-muted">
                    {pillar.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Endpoints Readiness */}
        <section
          id="endpoints"
          className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8"
        >
          <div className="flex flex-col gap-6 rounded-2xl border border-border bg-white p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-xl">
              <p className="font-mono text-xs font-medium uppercase tracking-wider text-accent">
                Live Engine Connected
              </p>
              <h2 className="mt-2 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                Run Find → Inspect → Open in the workspace
              </h2>
              <p className="mt-2 text-sm leading-6 text-muted">
                Server-side route handlers at{" "}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-foreground">
                  /api/find
                </code>
                ,{" "}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-foreground">
                  /api/inspect
                </code>
                , and{" "}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-foreground">
                  /api/open
                </code>{" "}
                connect to the standalone engine on port 8787 while keeping all
                API keys strictly server-side.
              </p>
            </div>
            <Link
              href="/dashboard"
              className="inline-flex h-11 shrink-0 items-center justify-center rounded-lg bg-foreground px-5 text-sm font-medium text-white transition-colors hover:bg-slate-800"
            >
              Open Dashboard
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>RULEWISE · FLAMSHIFT Hackathon MVP</p>
          <p>Privacy-first regulatory intelligence · Server-side engine on :8787</p>
        </div>
      </footer>
    </div>
  );
}
