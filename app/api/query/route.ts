import { NextRequest, NextResponse } from "next/server";
import { runGraph, Mode } from "@/lib/graph";

// ─── POST /api/query ──────────────────────────────────────────────────────────
// Body:
//   query   string                                  — the user's question
//   mode    "qa" | "revise" | "interview"           — which LangGraph node to route to
//   history Array<{role, content}>                  — last N turns for multi-turn context
//
// Returns:
//   answer  string                                  — LLM response
//   sources string[]                                — lecture titles that were retrieved

export async function POST(req: NextRequest) {
  let body: { query?: string; mode?: string; history?: unknown[] };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const query = typeof body.query === "string" ? body.query.trim() : "";
  if (!query) {
    return NextResponse.json({ error: "query is required" }, { status: 400 });
  }

  const VALID_MODES: Mode[] = ["qa", "revise", "interview"];
  const mode: Mode = VALID_MODES.includes(body.mode as Mode)
    ? (body.mode as Mode)
    : "qa";

  // Validate and sanitise history — keep last 10 turns max to control token usage
  const rawHistory = Array.isArray(body.history) ? body.history : [];
  const history = rawHistory
    .filter(
      (m): m is { role: "user" | "assistant"; content: string } =>
        typeof m === "object" &&
        m !== null &&
        ("role" in m) &&
        ("content" in m) &&
        ((m as { role: string }).role === "user" || (m as { role: string }).role === "assistant") &&
        typeof (m as { content: string }).content === "string"
    )
    .slice(-10);

  try {
    const { answer, sources } = await runGraph({ query, mode, history });
    return NextResponse.json({ answer, sources });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("Graph error:", message);
    return NextResponse.json(
      { error: "Failed to generate answer", detail: message },
      { status: 500 }
    );
  }
}
