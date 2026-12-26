# RULEWISE — Privacy-First Regulatory Intelligence for Indian SMEs

Built for **Hack the Flame 2.0 (FLAMSHIFT)** — **You.com: Freshness & Version Drift** track.

RULEWISE combines a Next.js App Router workspace (`localhost:3000`) with a standalone `agent-search/1` search and evidence engine (`127.0.0.1:8787`) powered by the You.com Web Search and Contents APIs.

## Architecture

- **Next.js App (`src/`, port `3000`):** Privacy-first SME landing page, minimal local business profile, interactive **Find → Inspect → Open** evidence workflow, warning banners (`outdated`, `injection`, `login_required`, `partial`), and a **Human Review** Impact Brief queue.
- **Standalone Engine (`engine/`, port `8787`):** Dependency-free Node.js HTTP server implementing `POST /find`, `POST /inspect`, and `POST /open` (`contract: "agent-search/1"`).
- **Security & Privacy:** All API keys (`YDC_API_KEY`) stay strictly server-side in `.env.local` (gitignored). No database, no document uploads, per-origin/account cache isolation, and hidden HTML prompt-injection stripping.

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure server-side environment variables:**
   ```bash
   cp .env.example .env.local
   # Set YDC_API_KEY in .env.local (never commit .env.local)
   ```

3. **Run the standalone engine (`127.0.0.1:8787`) and Next.js website (`localhost:3000`) in two terminals:**
   ```bash
   # Terminal 1
   npm run engine

   # Terminal 2
   npm run dev
   ```

4. **Open the app:** [http://localhost:3000](http://localhost:3000) and [http://localhost:3000/dashboard](http://localhost:3000/dashboard).

## Verification

```bash
# Engine unit & regression tests (37 tests)
node --test engine/search.test.mjs engine/engine.test.mjs engine/practice-regressions.test.mjs engine/sprint.test.mjs engine/rbi-evidence.test.mjs

# Lint & production build
npm run lint
npm run build

# Official benchmark local smoke check (ensure port 8787 is free first)
ENGINE_CMD="node engine/server.mjs --port 8787" PORT=8787 MODE=check QUERY="Reserve Bank of India circular MSME" bash run-benchmark.sh
```
