/**
 * Placeholder route handler for POST /api/inspect.
 *
 * Intentionally unimplemented until the exact FLAMSHIFT organiser
 * request/response schema is provided. All external API calls and
 * secrets must remain strictly server-side in this handler.
 */
export async function POST() {
  return Response.json(
    {
      error: "Not implemented",
      message:
        "POST /api/inspect is a placeholder awaiting the exact organiser specification.",
    },
    { status: 501 },
  );
}
