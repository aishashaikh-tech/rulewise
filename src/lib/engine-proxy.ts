/**
 * Server-side proxy helper forwarding Next.js /api/{find,inspect,open}
 * requests to the standalone agent-search/1 engine on 127.0.0.1:8787.
 * All secrets remain strictly server-side.
 */

const ENGINE_ORIGIN = (
  process.env.RULEWISE_ENGINE_URL || "http://127.0.0.1:8787"
).replace(/\/+$/, "");

export async function forwardToEngine(
  endpoint: "/find" | "/inspect" | "/open",
  request: Request,
): Promise<Response> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json(
      {
        error: {
          code: "unsupported",
          message: "Request body must be valid JSON.",
        },
      },
      { status: 400 },
    );
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return Response.json(
      {
        error: {
          code: "unsupported",
          message: "Request body must be a JSON object.",
        },
      },
      { status: 400 },
    );
  }

  const body = {
    contract: "agent-search/1",
    ...(payload as Record<string, unknown>),
  };

  try {
    const upstream = await fetch(`${ENGINE_ORIGIN}${endpoint}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(25_000),
    });

    const text = await upstream.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return Response.json(
        {
          error: {
            code: "internal",
            message: "Search engine returned a non-JSON response.",
          },
        },
        { status: 502 },
      );
    }

    return Response.json(parsed, { status: upstream.status });
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "TimeoutError";
    return Response.json(
      {
        error: {
          code: "internal",
          message: isTimeout
            ? "Search engine request timed out."
            : "Search engine is unreachable on 127.0.0.1:8787. Start it with `npm run engine`.",
        },
      },
      { status: isTimeout ? 504 : 502 },
    );
  }
}
