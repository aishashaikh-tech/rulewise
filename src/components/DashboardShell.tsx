"use client";

import { useState } from "react";
import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";

type SectionId = "overview" | "profile" | "updates" | "briefs" | "status";

const NAV_ITEMS: { id: SectionId; label: string; badge?: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "profile", label: "Business Profile" },
  { id: "updates", label: "Regulatory Updates", badge: "Stub" },
  { id: "briefs", label: "Impact Briefs" },
  { id: "status", label: "API Readiness" },
];

const PLACEHOLDER_ENDPOINTS = [
  {
    method: "POST",
    path: "/api/find",
    purpose: "Discover official regulatory updates matching the business profile.",
    status: "501 · Spec pending",
    file: "src/app/api/find/route.ts",
  },
  {
    method: "POST",
    path: "/api/inspect",
    purpose: "Inspect evidence and document metadata for version comparison.",
    status: "501 · Spec pending",
    file: "src/app/api/inspect/route.ts",
  },
  {
    method: "POST",
    path: "/api/open",
    purpose: "Open and retrieve official source content server-side.",
    status: "501 · Spec pending",
    file: "src/app/api/open/route.ts",
  },
];

function EmptyStateCard({
  title,
  description,
  note,
}: {
  title: string;
  description: string;
  note?: string;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-background text-muted">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M12 8V12M12 16H12.01M21 12C21 16.9706 16.9706 21 12 21C7.02944 21 3 16.9706 3 12C3 7.02944 7.02944 3 12 3C16.9706 3 21 7.02944 21 12Z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <h3 className="mt-4 text-base font-semibold text-foreground">{title}</h3>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">
        {description}
      </p>
      {note && (
        <p className="mx-auto mt-4 inline-flex items-center rounded-full border border-border bg-background px-3 py-1 font-mono text-[11px] text-muted">
          {note}
        </p>
      )}
    </div>
  );
}

export function DashboardShell() {
  const [activeSection, setActiveSection] = useState<SectionId>("overview");

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-border bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-4">
            <BrandLogo />
            <span className="hidden h-5 w-px bg-border sm:block" />
            <span className="hidden text-sm font-medium text-muted sm:block">
              Workspace Shell
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 font-mono text-[11px] font-medium text-amber-800 sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              Awaiting organiser specs
            </span>
            <Link
              href="/"
              className="inline-flex h-9 items-center justify-center rounded-lg border border-border bg-white px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-slate-50"
            >
              Back to Home
            </Link>
          </div>
        </div>

        {/* Mobile Nav Tabs */}
        <nav
          aria-label="Dashboard sections"
          className="flex gap-1 overflow-x-auto border-t border-border bg-white px-4 py-2 lg:hidden"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={
                  isActive
                    ? "shrink-0 rounded-lg bg-foreground px-3 py-1.5 text-xs font-medium text-white"
                    : "shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium text-muted hover:bg-slate-100 hover:text-foreground"
                }
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      <div className="mx-auto flex w-full max-w-7xl flex-1 gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {/* Desktop Sidebar */}
        <aside className="hidden w-60 shrink-0 lg:block">
          <div className="sticky top-24 space-y-6">
            <nav aria-label="Dashboard sections" className="space-y-1">
              {NAV_ITEMS.map((item) => {
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveSection(item.id)}
                    className={
                      isActive
                        ? "flex w-full items-center justify-between rounded-xl bg-foreground px-3.5 py-2.5 text-left text-sm font-medium text-white shadow-xs"
                        : "flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-muted transition-colors hover:bg-white hover:text-foreground"
                    }
                  >
                    <span>{item.label}</span>
                    {item.badge && (
                      <span
                        className={
                          isActive
                            ? "rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px] text-white"
                            : "rounded border border-border bg-white px-1.5 py-0.5 font-mono text-[10px] text-muted"
                        }
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="rounded-2xl border border-border bg-white p-4">
              <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-accent">
                Privacy Posture
              </p>
              <ul className="mt-3 space-y-2 text-xs leading-5 text-muted">
                <li>• API keys stay server-side only</li>
                <li>• No database or file uploads</li>
                <li>• No authentication in MVP shell</li>
                <li>• Human review required for briefs</li>
              </ul>
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <main className="min-w-0 flex-1 space-y-6">
          {activeSection === "overview" && (
            <>
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                <div>
                  <p className="font-mono text-xs font-medium uppercase tracking-wider text-accent">
                    Overview
                  </p>
                  <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
                    Regulatory Review Workspace
                  </h1>
                  <p className="mt-1 text-sm text-muted">
                    Initial shell for managing business context, official
                    updates, evidence diffs, and impact briefs.
                  </p>
                </div>
              </div>

              {/* Status Cards */}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  {
                    label: "Business Profile",
                    value: "Not configured",
                    sub: "Minimal local context",
                  },
                  {
                    label: "Discovered Updates",
                    value: "—",
                    sub: "POST /api/find stubbed",
                  },
                  {
                    label: "Version Comparisons",
                    value: "—",
                    sub: "POST /api/inspect · /open",
                  },
                  {
                    label: "Pending Review",
                    value: "0 briefs",
                    sub: "Human sign-off queue",
                  },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-2xl border border-border bg-white p-5"
                  >
                    <p className="text-xs font-medium text-muted">
                      {stat.label}
                    </p>
                    <p className="mt-2 text-xl font-semibold tracking-tight text-foreground">
                      {stat.value}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-muted">
                      {stat.sub}
                    </p>
                  </div>
                ))}
              </div>

              {/* Panels */}
              <div className="grid gap-6 xl:grid-cols-12">
                <section className="space-y-4 rounded-2xl border border-border bg-white p-6 xl:col-span-7">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-foreground">
                        Server-Side Route Placeholders
                      </h2>
                      <p className="mt-0.5 text-xs text-muted">
                        Schemas are intentionally omitted until exact organiser
                        specs are provided.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSection("status")}
                      className="text-xs font-medium text-accent hover:underline"
                    >
                      Details
                    </button>
                  </div>
                  <div className="divide-y divide-border rounded-xl border border-border">
                    {PLACEHOLDER_ENDPOINTS.map((ep) => (
                      <div
                        key={ep.path}
                        className="flex flex-col justify-between gap-2 p-4 sm:flex-row sm:items-center"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                              {ep.method}
                            </span>
                            <code className="font-mono text-xs font-medium text-foreground">
                              {ep.path}
                            </code>
                          </div>
                          <p className="mt-1 text-xs text-muted">
                            {ep.purpose}
                          </p>
                        </div>
                        <span className="w-fit shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-mono text-[11px] font-medium text-amber-800">
                          {ep.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="flex flex-col justify-between rounded-2xl border border-border bg-white p-6 xl:col-span-5">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">
                      Next Setup Checklist
                    </h2>
                    <p className="mt-0.5 text-xs text-muted">
                      Required before enabling live regulatory workflows.
                    </p>
                    <ol className="mt-4 space-y-3 text-sm text-muted">
                      <li className="flex items-start gap-2.5">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-teal-200 bg-accent-soft font-mono text-[10px] font-semibold text-accent">
                          1
                        </span>
                        <span>
                          Share exact request/response schemas for{" "}
                          <code className="font-mono text-xs text-foreground">
                            /find
                          </code>
                          ,{" "}
                          <code className="font-mono text-xs text-foreground">
                            /inspect
                          </code>{" "}
                          and{" "}
                          <code className="font-mono text-xs text-foreground">
                            /open
                          </code>
                          .
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-teal-200 bg-accent-soft font-mono text-[10px] font-semibold text-accent">
                          2
                        </span>
                        <span>
                          Copy{" "}
                          <code className="font-mono text-xs text-foreground">
                            .env.example
                          </code>{" "}
                          to{" "}
                          <code className="font-mono text-xs text-foreground">
                            .env.local
                          </code>{" "}
                          and add server-side API keys.
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-teal-200 bg-accent-soft font-mono text-[10px] font-semibold text-accent">
                          3
                        </span>
                        <span>
                          Confirm SME profile fields and impact brief review
                          criteria.
                        </span>
                      </li>
                    </ol>
                  </div>

                  <div className="mt-6 flex flex-wrap gap-2.5 pt-4 border-t border-border">
                    <button
                      type="button"
                      onClick={() => setActiveSection("profile")}
                      className="inline-flex h-9 items-center justify-center rounded-lg bg-foreground px-3.5 text-xs font-medium text-white transition-colors hover:bg-slate-800"
                    >
                      View Profile Shell
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSection("briefs")}
                      className="inline-flex h-9 items-center justify-center rounded-lg border border-border bg-white px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-slate-50"
                    >
                      View Brief Queue
                    </button>
                  </div>
                </section>
              </div>
            </>
          )}

          {activeSection === "profile" && (
            <section className="space-y-6">
              <div>
                <p className="font-mono text-xs font-medium uppercase tracking-wider text-accent">
                  Business Profile
                </p>
                <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
                  Basic SME Context
                </h1>
                <p className="mt-1 text-sm text-muted">
                  Placeholder section for minimal business attributes used to
                  match relevant Indian regulatory updates.
                </p>
              </div>
              <EmptyStateCard
                title="Profile form awaiting confirmed fields"
                description="Once the exact discovery parameters and target Indian regulatory scope are confirmed, a minimal privacy-first profile form will live here."
                note="No PII stored · No file uploads · No database"
              />
            </section>
          )}

          {activeSection === "updates" && (
            <section className="space-y-6">
              <div>
                <p className="font-mono text-xs font-medium uppercase tracking-wider text-accent">
                  Regulatory Updates
                </p>
                <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
                  Official Update Discovery
                </h1>
                <p className="mt-1 text-sm text-muted">
                  Server-side discovery and source evidence inspection will
                  appear here after connecting the organiser endpoints.
                </p>
              </div>
              <EmptyStateCard
                title="Discovery feed not connected yet"
                description="POST /api/find, POST /api/inspect, and POST /api/open are intentionally stubbed with HTTP 501 responses until exact organiser request and response schemas are supplied."
                note="Awaiting FLAMSHIFT endpoint specifications"
              />
            </section>
          )}

          {activeSection === "briefs" && (
            <section className="space-y-6">
              <div>
                <p className="font-mono text-xs font-medium uppercase tracking-wider text-accent">
                  Impact Briefs
                </p>
                <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
                  Human Review Queue
                </h1>
                <p className="mt-1 text-sm text-muted">
                  Evidence-backed impact summaries and version comparisons
                  staged for human decision-making.
                </p>
              </div>
              <EmptyStateCard
                title="No impact briefs staged yet"
                description="After live discovery and evidence inspection are wired up, generated briefs will appear here with cited passages and human-review controls."
                note="0 briefs pending review"
              />
            </section>
          )}

          {activeSection === "status" && (
            <section className="space-y-6">
              <div>
                <p className="font-mono text-xs font-medium uppercase tracking-wider text-accent">
                  API Readiness
                </p>
                <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
                  Endpoint & Environment Readiness
                </h1>
                <p className="mt-1 text-sm text-muted">
                  Current status of server-side route placeholders and local
                  environment configuration.
                </p>
              </div>

              <div className="overflow-hidden rounded-2xl border border-border bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border bg-background text-xs font-medium uppercase tracking-wider text-muted">
                      <tr>
                        <th className="px-5 py-3">Endpoint</th>
                        <th className="px-5 py-3">File</th>
                        <th className="px-5 py-3">Status</th>
                        <th className="px-5 py-3">Purpose</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {PLACEHOLDER_ENDPOINTS.map((ep) => (
                        <tr key={ep.path} className="align-top">
                          <td className="whitespace-nowrap px-5 py-4 font-mono text-xs font-medium text-foreground">
                            {ep.method} {ep.path}
                          </td>
                          <td className="whitespace-nowrap px-5 py-4 font-mono text-xs text-muted">
                            {ep.file}
                          </td>
                          <td className="whitespace-nowrap px-5 py-4">
                            <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-mono text-[11px] font-medium text-amber-800">
                              {ep.status}
                            </span>
                          </td>
                          <td className="px-5 py-4 text-xs leading-5 text-muted">
                            {ep.purpose}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-white p-6">
                <h2 className="text-sm font-semibold text-foreground">
                  Environment placeholders (.env.example)
                </h2>
                <p className="mt-1 text-xs leading-5 text-muted">
                  All variables are server-side only (no{" "}
                  <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-foreground">
                    NEXT_PUBLIC_
                  </code>{" "}
                  secrets).{" "}
                  <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-foreground">
                    .env.local
                  </code>{" "}
                  is gitignored.
                </p>
                <ul className="mt-4 flex flex-wrap gap-2">
                  {[
                    "FLAMSHIFT_API_BASE_URL",
                    "FLAMSHIFT_API_KEY",
                    "LLM_PROVIDER",
                    "LLM_API_KEY",
                    "LLM_MODEL",
                  ].map((key) => (
                    <li
                      key={key}
                      className="rounded-md border border-border bg-background px-2.5 py-1 font-mono text-xs text-foreground"
                    >
                      {key}
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
