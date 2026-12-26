"use client";

import { useState } from "react";
import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";

type SectionId = "overview" | "profile" | "updates" | "briefs" | "status";

interface FindResult {
  url: string;
  title: string;
  date: string | null;
  trust: number;
  why: string;
}

interface OutlineSlice {
  slice_id: string;
  kind: "section" | "table" | "chart";
  title: string;
  tokens: number;
}

interface EngineWarning {
  code: string;
  detail: string;
}

interface OpenedSlice {
  url: string;
  slice_id: string;
  kind: "section" | "table" | "chart";
  content: string;
  date: string | null;
  warnings: EngineWarning[];
}

interface ImpactBrief {
  id: string;
  title: string;
  url: string;
  slice_id: string;
  kind: "section" | "table" | "chart";
  date: string | null;
  excerpt: string;
  warnings: EngineWarning[];
  status: "pending" | "approved" | "flagged";
}

interface BusinessProfile {
  entityType: string;
  sector: string;
  state: string;
  role: string;
  defaultFreshnessDays: string;
}

const DEFAULT_PROFILE: BusinessProfile = {
  entityType: "Private Limited SME",
  sector: "Manufacturing & B2B Services",
  state: "Maharashtra",
  role: "Indian SME compliance officer",
  defaultFreshnessDays: "90",
};

const QUICK_QUERIES = [
  "Reserve Bank of India circular MSME 2026",
  "GST Council SME compliance update",
  "SEBI SME disclosure norms",
];

const NAV_ITEMS: { id: SectionId; label: string; badge?: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "profile", label: "Business Profile" },
  { id: "updates", label: "Find & Inspect", badge: "Live" },
  { id: "briefs", label: "Impact Briefs" },
  { id: "status", label: "API Readiness" },
];

const API_ENDPOINTS = [
  {
    method: "POST",
    path: "/api/find",
    purpose: "Discover official regulatory updates matching query, role, and freshness.",
    status: "Live · :8787",
    file: "src/app/api/find/route.ts",
  },
  {
    method: "POST",
    path: "/api/inspect",
    purpose: "Inspect a source page for addressable sections, tables, charts, and warnings.",
    status: "Live · :8787",
    file: "src/app/api/inspect/route.ts",
  },
  {
    method: "POST",
    path: "/api/open",
    purpose: "Retrieve the exact requested evidence slice with verified dates and warnings.",
    status: "Live · :8787",
    file: "src/app/api/open/route.ts",
  },
];

function WarningBanner({ warnings }: { warnings: EngineWarning[] }) {
  if (!warnings.length) return null;
  return (
    <div className="space-y-2">
      {warnings.map((w, idx) => (
        <div
          key={`${w.code}-${idx}`}
          className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
        >
          <span className="shrink-0 rounded bg-amber-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase">
            {w.code}
          </span>
          <span className="leading-5">{w.detail}</span>
        </div>
      ))}
    </div>
  );
}

export function DashboardShell() {
  const [activeSection, setActiveSection] = useState<SectionId>("overview");

  // Minimal privacy-first profile (client-state only, no DB/PII upload)
  const [profile, setProfile] = useState<BusinessProfile>(DEFAULT_PROFILE);
  const [profileSaved, setProfileSaved] = useState(false);

  // Find -> Inspect -> Open state
  const [query, setQuery] = useState("Reserve Bank of India circular MSME 2026");
  const [roleInput, setRoleInput] = useState(DEFAULT_PROFILE.role);
  const [freshnessDays, setFreshnessDays] = useState<string>("");

  const [findLoading, setFindLoading] = useState(false);
  const [findError, setFindError] = useState<string | null>(null);
  const [results, setResults] = useState<FindResult[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  const [selectedUrl, setSelectedUrl] = useState<string | null>(null);
  const [selectedTitle, setSelectedTitle] = useState<string>("");
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [outline, setOutline] = useState<OutlineSlice[]>([]);
  const [inspectWarnings, setInspectWarnings] = useState<EngineWarning[]>([]);

  const [openLoadingId, setOpenLoadingId] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [stageWarning, setStageWarning] = useState<string | null>(null);
  const [openedSlice, setOpenedSlice] = useState<OpenedSlice | null>(null);

  const [briefs, setBriefs] = useState<ImpactBrief[]>([]);

  async function runFind(overrideQuery?: string) {
    const q = (overrideQuery ?? query).trim();
    if (!q) {
      setFindError("Please enter a regulatory search query.");
      return;
    }
    setFindLoading(true);
    setFindError(null);
    setInspectError(null);
    setOpenError(null);
    setStageWarning(null);
    setHasSearched(true);
    setSelectedUrl(null);
    setOutline([]);
    setInspectWarnings([]);
    setOpenedSlice(null);

    const parsedDays = Number(freshnessDays);
    const freshness =
      freshnessDays && Number.isInteger(parsedDays) && parsedDays > 0
        ? { max_age_days: parsedDays }
        : null;

    try {
      const res = await fetch("/api/find", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contract: "agent-search/1",
          query: q,
          role: roleInput.trim() ? roleInput.trim() : null,
          freshness,
        }),
      });
      const data = await res.json();
      if (!res.ok || data?.error) {
        setResults([]);
        setFindError(data?.error?.message || `Search failed (HTTP ${res.status}).`);
        return;
      }
      setResults(Array.isArray(data.results) ? data.results : []);
    } catch {
      setResults([]);
      setFindError("Could not reach /api/find. Ensure Next.js and the engine (:8787) are running.");
    } finally {
      setFindLoading(false);
    }
  }

  async function runInspect(item: FindResult) {
    setSelectedUrl(item.url);
    setSelectedTitle(item.title);
    setInspectLoading(true);
    setInspectError(null);
    setOutline([]);
    setInspectWarnings([]);
    setOpenedSlice(null);
    setOpenError(null);

    try {
      const res = await fetch("/api/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contract: "agent-search/1",
          url: item.url,
          query: query.trim() || item.title,
        }),
      });
      const data = await res.json();
      if (!res.ok || data?.error) {
        setInspectError(data?.error?.message || `Inspect failed (HTTP ${res.status}).`);
        return;
      }
      setOutline(Array.isArray(data.outline) ? data.outline : []);
      setInspectWarnings(Array.isArray(data.warnings) ? data.warnings : []);
    } catch {
      setInspectError("Could not reach /api/inspect.");
    } finally {
      setInspectLoading(false);
    }
  }

  async function runOpen(slice: OutlineSlice) {
    if (!selectedUrl) return;
    setOpenLoadingId(slice.slice_id);
    setOpenError(null);
    setStageWarning(null);

    try {
      const res = await fetch("/api/open", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contract: "agent-search/1",
          url: selectedUrl,
          slice_id: slice.slice_id,
        }),
      });
      const data = await res.json();
      if (!res.ok || data?.error) {
        setOpenError(data?.error?.message || `Open failed (HTTP ${res.status}).`);
        return;
      }
      setOpenedSlice({
        url: selectedUrl,
        slice_id: data.slice_id,
        kind: data.kind,
        content: data.content,
        date: data.date ?? null,
        warnings: Array.isArray(data.warnings) ? data.warnings : [],
      });
    } catch {
      setOpenError("Could not reach /api/open.");
    } finally {
      setOpenLoadingId(null);
    }
  }

  function isLowQualityEvidence(slice: OpenedSlice): string | null {
    const clean = slice.content
      .replace(/\b(skip\s+to\s+(?:main\s+)?content|not\s+pressed|follow\s+rbi|all\s+months)\b/gi, "")
      .replace(/\s+/g, " ")
      .trim();
    if (clean.length < 60) {
      return "This slice does not contain enough substantive regulatory evidence to stage for review. Open a table or detailed section slice instead.";
    }
    if (
      /skip\s+to\s+(?:main\s+)?content|not\s+pressed/i.test(slice.content) &&
      clean.length < 220
    ) {
      return "This slice appears to contain navigation or interface text rather than regulatory evidence. Select a table or substantive section slice instead.";
    }
    return null;
  }

  function stageBrief() {
    if (!openedSlice) return;
    const lowQualityReason = isLowQualityEvidence(openedSlice);
    if (lowQualityReason) {
      setStageWarning(lowQualityReason);
      return;
    }
    setStageWarning(null);
    const id = `${openedSlice.url}#${openedSlice.slice_id}`;
    if (briefs.some((b) => b.id === id)) {
      setActiveSection("briefs");
      return;
    }
    setBriefs((prev) => [
      {
        id,
        title: selectedTitle || openedSlice.url,
        url: openedSlice.url,
        slice_id: openedSlice.slice_id,
        kind: openedSlice.kind,
        date: openedSlice.date,
        excerpt: openedSlice.content.slice(0, 800),
        warnings: openedSlice.warnings,
        status: "pending",
      },
      ...prev,
    ]);
    setActiveSection("briefs");
  }

  function updateBriefStatus(id: string, status: ImpactBrief["status"]) {
    setBriefs((prev) => prev.map((b) => (b.id === id ? { ...b, status } : b)));
  }

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-border bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-4">
            <BrandLogo />
            <span className="hidden h-5 w-px bg-border sm:block" />
            <span className="hidden text-sm font-medium text-muted sm:block">
              Regulatory Workspace
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-1.5 rounded-full border border-teal-200 bg-accent-soft px-2.5 py-1 font-mono text-[11px] font-medium text-accent sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" />
              Engine connected (:8787)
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
                            : "rounded border border-teal-200 bg-accent-soft px-1.5 py-0.5 font-mono text-[10px] text-accent"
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
                <li>• Untrusted-data warning checks</li>
                <li>• Human sign-off before action</li>
              </ul>
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <main className="min-w-0 flex-1 space-y-6">
          {activeSection === "overview" && (
            <>
              <div>
                <p className="font-mono text-xs font-medium uppercase tracking-wider text-accent">
                  Overview
                </p>
                <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
                  Regulatory Review Workspace
                </h1>
                <p className="mt-1 text-sm text-muted">
                  Discover official updates, inspect evidence slices, check freshness and injection warnings, and stage impact briefs for human review.
                </p>
              </div>

              {/* Status Cards */}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  {
                    label: "Business Profile",
                    value: profile.sector.split(" ")[0],
                    sub: `${profile.state} · ${profile.entityType}`,
                  },
                  {
                    label: "Discovered Updates",
                    value: hasSearched ? String(results.length) : "Ready",
                    sub: "POST /api/find connected",
                  },
                  {
                    label: "Inspected Slices",
                    value: selectedUrl ? String(outline.length) : "—",
                    sub: "POST /api/inspect · /open",
                  },
                  {
                    label: "Impact Briefs",
                    value: `${briefs.length} staged`,
                    sub: `${briefs.filter((b) => b.status === "pending").length} pending review`,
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
                        Server-Side Engine Routes
                      </h2>
                      <p className="mt-0.5 text-xs text-muted">
                        All external You.com API calls run server-side via 127.0.0.1:8787.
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
                    {API_ENDPOINTS.map((ep) => (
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
                        <span className="w-fit shrink-0 rounded-full border border-teal-200 bg-accent-soft px-2.5 py-0.5 font-mono text-[11px] font-medium text-accent">
                          {ep.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="flex flex-col justify-between rounded-2xl border border-border bg-white p-6 xl:col-span-5">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">
                      Start Review Workflow
                    </h2>
                    <p className="mt-0.5 text-xs text-muted">
                      Run end-to-end discovery and evidence inspection in three steps.
                    </p>
                    <ol className="mt-4 space-y-3 text-sm text-muted">
                      <li className="flex items-start gap-2.5">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-teal-200 bg-accent-soft font-mono text-[10px] font-semibold text-accent">
                          1
                        </span>
                        <span>
                          Review your minimal SME context in{" "}
                          <strong className="font-medium text-foreground">Business Profile</strong>.
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-teal-200 bg-accent-soft font-mono text-[10px] font-semibold text-accent">
                          2
                        </span>
                        <span>
                          Run <strong className="font-medium text-foreground">Find &amp; Inspect</strong> to locate official updates and open exact slices.
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-teal-200 bg-accent-soft font-mono text-[10px] font-semibold text-accent">
                          3
                        </span>
                        <span>
                          Stage verified excerpts into <strong className="font-medium text-foreground">Impact Briefs</strong> for human sign-off.
                        </span>
                      </li>
                    </ol>
                  </div>

                  <div className="mt-6 flex flex-wrap gap-2.5 pt-4 border-t border-border">
                    <button
                      type="button"
                      onClick={() => setActiveSection("updates")}
                      className="inline-flex h-9 items-center justify-center rounded-lg bg-accent px-3.5 text-xs font-medium text-white transition-colors hover:bg-accent-hover"
                    >
                      Launch Find &amp; Inspect
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSection("profile")}
                      className="inline-flex h-9 items-center justify-center rounded-lg border border-border bg-white px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-slate-50"
                    >
                      Edit Business Profile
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
                  Minimal SME Context
                </h1>
                <p className="mt-1 text-sm text-muted">
                  Kept strictly in browser state. No sensitive filings, PAN/GSTIN identifiers, or credentials are stored.
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setRoleInput(profile.role);
                  setFreshnessDays(profile.defaultFreshnessDays);
                  setProfileSaved(true);
                }}
                className="rounded-2xl border border-border bg-white p-6 space-y-4"
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block space-y-1.5 text-xs font-medium text-foreground">
                    <span>Entity Type</span>
                    <input
                      type="text"
                      value={profile.entityType}
                      onChange={(e) => {
                        setProfileSaved(false);
                        setProfile((p) => ({ ...p, entityType: e.target.value }));
                      }}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1.5 text-xs font-medium text-foreground">
                    <span>Sector / Industry</span>
                    <input
                      type="text"
                      value={profile.sector}
                      onChange={(e) => {
                        setProfileSaved(false);
                        setProfile((p) => ({ ...p, sector: e.target.value }));
                      }}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1.5 text-xs font-medium text-foreground">
                    <span>State / Jurisdiction</span>
                    <input
                      type="text"
                      value={profile.state}
                      onChange={(e) => {
                        setProfileSaved(false);
                        setProfile((p) => ({ ...p, state: e.target.value }));
                      }}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1.5 text-xs font-medium text-foreground">
                    <span>Review Role</span>
                    <input
                      type="text"
                      value={profile.role}
                      onChange={(e) => {
                        setProfileSaved(false);
                        setProfile((p) => ({ ...p, role: e.target.value }));
                      }}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="submit"
                    className="inline-flex h-9 items-center justify-center rounded-lg bg-foreground px-4 text-xs font-medium text-white transition-colors hover:bg-slate-800"
                  >
                    Apply Context
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const suggested = `${profile.sector} regulatory compliance India`;
                      setQuery(suggested);
                      setRoleInput(profile.role);
                      setActiveSection("updates");
                      void runFind(suggested);
                    }}
                    className="inline-flex h-9 items-center justify-center rounded-lg bg-accent px-4 text-xs font-medium text-white transition-colors hover:bg-accent-hover"
                  >
                    Search Updates for Profile
                  </button>
                  {profileSaved && (
                    <span className="font-mono text-xs text-accent">
                      Profile context applied
                    </span>
                  )}
                </div>
              </form>
            </section>
          )}

          {activeSection === "updates" && (
            <section className="space-y-6">
              <div>
                <p className="font-mono text-xs font-medium uppercase tracking-wider text-accent">
                  Find → Inspect → Open
                </p>
                <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
                  Official Update Discovery &amp; Evidence
                </h1>
                <p className="mt-1 text-sm text-muted">
                  Search official sources, inspect slice outlines with freshness/injection warnings, and open exact passages.
                </p>
              </div>

              {/* Search Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runFind();
                }}
                className="rounded-2xl border border-border bg-white p-5 space-y-4"
              >
                <div className="grid gap-3 md:grid-cols-12">
                  <label className="block space-y-1 text-xs font-medium text-foreground md:col-span-6">
                    <span>Regulatory Query</span>
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="e.g. Reserve Bank of India circular MSME 2026"
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1 text-xs font-medium text-foreground md:col-span-3">
                    <span>Role (optional)</span>
                    <input
                      type="text"
                      value={roleInput}
                      onChange={(e) => setRoleInput(e.target.value)}
                      placeholder="compliance officer"
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1 text-xs font-medium text-foreground md:col-span-3">
                    <span>Freshness Window</span>
                    <select
                      value={freshnessDays}
                      onChange={(e) => setFreshnessDays(e.target.value)}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
                    >
                      <option value="">Any date</option>
                      <option value="7">Last 7 days</option>
                      <option value="30">Last 30 days</option>
                      <option value="90">Last 90 days</option>
                      <option value="365">Last 365 days</option>
                    </select>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {QUICK_QUERIES.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setQuery(preset);
                          void runFind(preset);
                        }}
                        className="rounded-full border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-muted transition-colors hover:border-slate-300 hover:text-foreground"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <button
                    type="submit"
                    disabled={findLoading}
                    className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg bg-accent px-5 text-sm font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-60"
                  >
                    {findLoading ? "Searching..." : "Find Sources"}
                  </button>
                </div>
              </form>

              {findError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                >
                  {findError}
                </div>
              )}

              {hasSearched && !findLoading && !findError && results.length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                  <h3 className="text-sm font-semibold text-foreground">
                    No matching results found
                  </h3>
                  <p className="mt-1 text-xs text-muted">
                    Try broadening your query or relaxing the freshness window.
                  </p>
                </div>
              )}

              {/* Results + Inspect/Open split */}
              {results.length > 0 && (
                <div className="grid gap-6 xl:grid-cols-12">
                  {/* Left: Find Results */}
                  <div className="space-y-3 xl:col-span-5">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-foreground">
                        1. Ranked Sources ({results.length})
                      </h2>
                    </div>
                    {results.map((item) => {
                      const isSelected = selectedUrl === item.url;
                      return (
                        <div
                          key={item.url}
                          className={
                            isSelected
                              ? "rounded-2xl border-2 border-accent bg-white p-4 space-y-2.5"
                              : "rounded-2xl border border-border bg-white p-4 space-y-2.5"
                          }
                        >
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-semibold leading-5 text-foreground">
                              {item.title}
                            </h3>
                            <span className="shrink-0 rounded-md border border-teal-200 bg-accent-soft px-2 py-0.5 font-mono text-[10px] font-medium text-accent">
                              trust {item.trust.toFixed(2)}
                            </span>
                          </div>
                          <p className="truncate font-mono text-[11px] text-muted">
                            {item.url}
                          </p>
                          <p className="text-xs leading-5 text-muted">
                            {item.why}
                          </p>
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="font-mono text-[11px] text-muted">
                              {item.date ? `Date: ${item.date}` : "Date: unknown"}
                            </span>
                            <button
                              type="button"
                              onClick={() => void runInspect(item)}
                              disabled={inspectLoading && isSelected}
                              className="inline-flex h-8 items-center justify-center rounded-lg bg-foreground px-3 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
                            >
                              {inspectLoading && isSelected ? "Inspecting..." : "Inspect"}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Right: Inspect Outline + Open Slice */}
                  <div className="space-y-4 xl:col-span-7">
                    <div className="rounded-2xl border border-border bg-white p-5 space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-sm font-semibold text-foreground">
                          2. Inspect Slices
                        </h2>
                        {selectedUrl && (
                          <span className="truncate max-w-xs font-mono text-[11px] text-muted">
                            {selectedUrl}
                          </span>
                        )}
                      </div>

                      {!selectedUrl && (
                        <p className="text-xs text-muted">
                          Select any source on the left and click{" "}
                          <strong className="font-medium text-foreground">Inspect</strong>{" "}
                          to extract addressable sections, tables, and charts.
                        </p>
                      )}

                      {inspectLoading && (
                        <p className="font-mono text-xs text-accent">
                          Fetching and slicing source document...
                        </p>
                      )}

                      {inspectError && (
                        <div
                          role="alert"
                          className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
                        >
                          {inspectError}
                        </div>
                      )}

                      <WarningBanner warnings={inspectWarnings} />

                      {outline.length > 0 && (
                        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                          {outline.map((slice) => {
                            const isOpened = openedSlice?.slice_id === slice.slice_id;
                            const isOpening = openLoadingId === slice.slice_id;
                            return (
                              <div
                                key={slice.slice_id}
                                className={
                                  isOpened
                                    ? "flex items-center justify-between gap-3 rounded-xl border border-accent bg-accent-soft/50 px-3.5 py-2.5"
                                    : "flex items-center justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-2.5"
                                }
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-muted border border-border">
                                      {slice.kind}
                                    </span>
                                    <p className="truncate text-xs font-medium text-foreground">
                                      {slice.title}
                                    </p>
                                  </div>
                                  <p className="mt-0.5 truncate font-mono text-[10px] text-muted">
                                    {slice.slice_id} · ~{slice.tokens} tokens
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => void runOpen(slice)}
                                  disabled={isOpening}
                                  className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg border border-border bg-white px-3 text-xs font-medium text-foreground transition-colors hover:bg-slate-50 disabled:opacity-60"
                                >
                                  {isOpening ? "Opening..." : "Open"}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Open Evidence Viewer */}
                    <div className="rounded-2xl border border-border bg-white p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-sm font-semibold text-foreground">
                          3. Opened Evidence
                        </h2>
                        {openedSlice && (
                          <button
                            type="button"
                            onClick={stageBrief}
                            className="inline-flex h-8 items-center justify-center rounded-lg bg-accent px-3 text-xs font-medium text-white transition-colors hover:bg-accent-hover"
                          >
                            Stage for Human Review
                          </button>
                        )}
                      </div>

                      {openError && (
                        <div
                          role="alert"
                          className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
                        >
                          {openError}
                        </div>
                      )}

                      {stageWarning && (
                        <div
                          role="alert"
                          className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
                        >
                          {stageWarning}
                        </div>
                      )}

                      {!openedSlice && !openError && (
                        <p className="text-xs text-muted">
                          Click <strong className="font-medium text-foreground">Open</strong> on any slice above to view exact verified evidence.
                        </p>
                      )}

                      {openedSlice && (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-muted">
                            <span className="rounded bg-slate-100 px-2 py-0.5 text-foreground">
                              {openedSlice.kind}
                            </span>
                            <span>slice_id: {openedSlice.slice_id}</span>
                            <span>·</span>
                            <span>date: {openedSlice.date ?? "null"}</span>
                          </div>
                          <WarningBanner warnings={openedSlice.warnings} />
                          <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-xl border border-border bg-background p-4 font-mono text-xs leading-6 text-foreground">
                            {openedSlice.content}
                          </pre>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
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
                  Evidence-backed excerpts staged from opened slices for explicit human sign-off.
                </p>
              </div>

              {briefs.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                  <h3 className="text-base font-semibold text-foreground">
                    No impact briefs staged yet
                  </h3>
                  <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">
                    Use Find &amp; Inspect to open an evidence slice, then click{" "}
                    <strong className="font-medium text-foreground">Stage for Human Review</strong>.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveSection("updates")}
                    className="mt-4 inline-flex h-9 items-center justify-center rounded-lg bg-accent px-4 text-xs font-medium text-white transition-colors hover:bg-accent-hover"
                  >
                    Go to Find &amp; Inspect
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {briefs.map((brief) => (
                    <div
                      key={brief.id}
                      className="rounded-2xl border border-border bg-white p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold text-foreground">
                            {brief.title}
                          </h3>
                          <p className="truncate font-mono text-[11px] text-muted">
                            {brief.url} · {brief.slice_id} · date: {brief.date ?? "null"}
                          </p>
                        </div>
                        <span
                          className={
                            brief.status === "approved"
                              ? "rounded-full border border-teal-200 bg-accent-soft px-2.5 py-0.5 font-mono text-[11px] font-medium text-accent"
                              : brief.status === "flagged"
                                ? "rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-mono text-[11px] font-medium text-amber-800"
                                : "rounded-full border border-border bg-background px-2.5 py-0.5 font-mono text-[11px] font-medium text-muted"
                          }
                        >
                          {brief.status}
                        </span>
                      </div>
                      <WarningBanner warnings={brief.warnings} />
                      <p className="whitespace-pre-wrap rounded-xl border border-border bg-background p-3.5 text-xs leading-6 text-foreground">
                        {brief.excerpt}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => updateBriefStatus(brief.id, "approved")}
                          className="inline-flex h-8 items-center justify-center rounded-lg bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => updateBriefStatus(brief.id, "flagged")}
                          className="inline-flex h-8 items-center justify-center rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-medium text-amber-900 hover:bg-amber-100"
                        >
                          Flag for Legal
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setBriefs((prev) => prev.filter((b) => b.id !== brief.id))
                          }
                          className="inline-flex h-8 items-center justify-center rounded-lg border border-border bg-white px-3 text-xs font-medium text-muted hover:text-foreground"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {activeSection === "status" && (
            <section className="space-y-6">
              <div>
                <p className="font-mono text-xs font-medium uppercase tracking-wider text-accent">
                  API Readiness
                </p>
                <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
                  Endpoint &amp; Environment Readiness
                </h1>
                <p className="mt-1 text-sm text-muted">
                  Next.js API routes proxy server-side to the standalone agent-search/1 engine on 127.0.0.1:8787.
                </p>
              </div>

              {/* Mobile stacked cards (avoids horizontal clipping) */}
              <div className="space-y-3 md:hidden">
                {API_ENDPOINTS.map((ep) => (
                  <div
                    key={ep.path}
                    className="rounded-2xl border border-border bg-white p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <code className="font-mono text-xs font-semibold text-foreground">
                        {ep.method} {ep.path}
                      </code>
                      <span className="rounded-full border border-teal-200 bg-accent-soft px-2.5 py-0.5 font-mono text-[11px] font-medium text-accent">
                        {ep.status}
                      </span>
                    </div>
                    <p className="text-xs leading-5 text-muted">{ep.purpose}</p>
                    <p className="font-mono text-[11px] text-muted">{ep.file}</p>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden overflow-hidden rounded-2xl border border-border bg-white md:block">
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
                    {API_ENDPOINTS.map((ep) => (
                      <tr key={ep.path} className="align-top">
                        <td className="whitespace-nowrap px-5 py-4 font-mono text-xs font-medium text-foreground">
                          {ep.method} {ep.path}
                        </td>
                        <td className="whitespace-nowrap px-5 py-4 font-mono text-xs text-muted">
                          {ep.file}
                        </td>
                        <td className="whitespace-nowrap px-5 py-4">
                          <span className="inline-flex rounded-full border border-teal-200 bg-accent-soft px-2.5 py-0.5 font-mono text-[11px] font-medium text-accent">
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

              <div className="rounded-2xl border border-border bg-white p-6">
                <h2 className="text-sm font-semibold text-foreground">
                  Server-side environment variables
                </h2>
                <p className="mt-1 text-xs leading-5 text-muted">
                  All variables stay server-side only (zero{" "}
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
                    "YDC_API_KEY",
                    "RULEWISE_ENGINE_URL",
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
