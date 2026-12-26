import type { Metadata } from "next";
import { DashboardShell } from "@/components/DashboardShell";

export const metadata: Metadata = {
  title: "Dashboard — RULEWISE",
  description:
    "Initial workspace shell for regulatory discovery, evidence review, and impact briefs.",
};

export default function DashboardPage() {
  return <DashboardShell />;
}
