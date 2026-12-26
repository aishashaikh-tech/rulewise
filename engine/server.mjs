import http from "node:http";
import { loadLocalEnv, getYouApiKey } from "./env.mjs";
import { handleFind, handleInspect, handleOpen } from "./handlers.mjs";
import { logEndpointSummary } from "./logger.mjs";
import {
  ContractError,
  REPLY_LIMITS,
  clampUtf8,
  redactSecrets,
} from "./security.mjs";

loadLocalEnv();

function parsePort(argv) {
  const idx = argv.indexOf("--port");
  if (idx !== -1 && argv[idx + 1]) {
    const n = Number(argv[idx + 1]);
    if (Number.isInteger(n) && n >= 1 && n <= 65535) return n;
  }
  const envPort = Number(process.env.PORT);
  if (Number.isInteger(envPort) && envPort >= 1 && envPort <= 65535) return envPort;
  return 8787;
}

const HOST = "127.0.0.1";
const PORT = parsePort(process.argv.slice(2));
const MAX_REQUEST_BYTES = 256 * 1024;

function sendJson(res, status, payload, path = null) {
  let body = JSON.stringify(payload);
  const limit = path && Object.hasOwn(REPLY_LIMITS, path) ? REPLY_LIMITS[path] : 65536;
  if (Buffer.byteLength(body, "utf8") > limit) {
    const safeMsg = clampUtf8("Response exceeded allowed size limit.", 200).text;
    body = JSON.stringify({ error: { code: "internal", message: safeMsg } });
    status = 500;
  }
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body, "utf8"),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_REQUEST_BYTES) {
        reject(new ContractError("unsupported", "Request body too large.", 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (size === 0) {
        reject(new ContractError("unsupported", "Request body must be valid JSON.", 400));
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new ContractError("unsupported", "Malformed JSON request body.", 400));
      }
    });
    req.on("error", () => {
      reject(new ContractError("internal", "Failed to read request body.", 500));
    });
  });
}

const ROUTES = {
  "/find": handleFind,
  "/inspect": handleInspect,
  "/open": handleOpen,
};

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || "/").split("?")[0];

  if (!Object.hasOwn(ROUTES, urlPath)) {
    sendJson(res, 404, {
      error: { code: "not_found", message: `Unknown endpoint: ${urlPath}` },
    });
    return;
  }

  if (req.method !== "POST") {
    sendJson(res, 405, {
      error: { code: "unsupported", message: "Only POST JSON requests are supported." },
    });
    return;
  }

  let body;
  const started = performance.now();
  try {
    body = await readJsonBody(req);
    const handler = ROUTES[urlPath];
    const reply = await handler(body);
    const bytes = Buffer.byteLength(JSON.stringify(reply), "utf8");
    const count = Array.isArray(reply?.results)
      ? reply.results.length
      : Array.isArray(reply?.outline)
        ? reply.outline.length
        : 1;
    logEndpointSummary({
      endpoint: urlPath,
      status: 200,
      ms: performance.now() - started,
      count,
      date: reply?.date ?? null,
      warnings: reply?.warnings || [],
      bytes,
    });
    sendJson(res, 200, reply, urlPath);
  } catch (err) {
    if (err instanceof ContractError) {
      logEndpointSummary({
        endpoint: urlPath,
        status: err.status || 400,
        ms: performance.now() - started,
        errorCode: err.code,
      });
      sendJson(
        res,
        err.status || 400,
        {
          error: {
            code: err.code,
            message: redactSecrets(err.message, body?.account),
          },
        },
        urlPath,
      );
      return;
    }
    const safeMsg = redactSecrets(err?.message || "Unexpected engine error.", body?.account);
    logEndpointSummary({
      endpoint: urlPath,
      status: 500,
      ms: performance.now() - started,
      errorCode: "internal",
    });
    sendJson(
      res,
      500,
      { error: { code: "internal", message: safeMsg } },
      urlPath,
    );
  }
});

// Keep timeouts safely aligned with benchmark runner expectations
server.requestTimeout = 58_000;
server.headersTimeout = 10_000;

server.listen(PORT, HOST, () => {
  const searchMode = getYouApiKey()
    ? "You.com + Wikipedia API fallback"
    : "Wikipedia API fallback (set YDC_API_KEY for full web search)";
  console.log(`RULEWISE engine listening on http://${HOST}:${PORT} (${searchMode})`);
});

function shutdown() {
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
