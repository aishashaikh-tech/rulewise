# RULEWISE — Privacy-First Regulatory Intelligence for Indian SMEs

Built for **Hack the Flame 2.0** by **Team FLAMSHIFT** — **You.com: Freshness & Version Drift** track.

**Team members:** Aisha Shaikh and Mohammed Shaikh.

RULEWISE combines a Next.js App Router workspace (`localhost:3000`) with a standalone `agent-search/1` search and evidence engine (`127.0.0.1:8787`) powered by the You.com Web Search and Contents APIs.

## Architecture

- **Next.js App (`src/`, port `3000`):** Privacy-first SME landing page, minimal local business profile, interactive **Find → Inspect → Open** evidence workflow, warning banners (`outdated`, `injection`, `login_required`, `partial`), and a **Human Review** Impact Brief queue.
- **Standalone Engine (`engine/`, port `8787`):** Dependency-free Node.js HTTP server implementing `POST /find`, `POST /inspect`, and `POST /open` (`contract: "agent-search/1"`).
- **Security & Privacy:** The You.com API key (`YDC_API_KEY`) is configured server-side in `.env.local` (gitignored). No database or document uploads are required by the prototype. The engine includes per-origin/account cache isolation and HTML prompt-injection stripping.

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

The latest recorded local verification run completed **51 engine tests successfully**, and the lint, production build and `MODE=check` smoke check passed at that point. Re-run the checks on the current checkout before relying on these results:

```bash
node --test engine/search.test.mjs engine/engine.test.mjs engine/practice-regressions.test.mjs engine/sprint.test.mjs engine/rbi-evidence.test.mjs
npm run lint
npm run build
```

The organiser-provided benchmark runner is not included in this repository. To run the official benchmark, follow the organiser's instructions and use the supplied `run-benchmark.sh` script locally. Do not commit API keys or private benchmark credentials.
