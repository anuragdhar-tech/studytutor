import { NextRequest, NextResponse } from "next/server";
import { RecursiveCharacterTextSplitter } from "langchain/text_splitter";
import { createHash } from "crypto";
import { embeddings } from "@/lib/embeddings";
import { supabaseAdmin } from "@/lib/supabase";

// ─── Config ───────────────────────────────────────────────────────────────────

const CHUNK_SIZE    = 500;
const CHUNK_OVERLAP = 80;

const splitter = new RecursiveCharacterTextSplitter({
  chunkSize: CHUNK_SIZE * 4,
  chunkOverlap: CHUNK_OVERLAP * 4,
  separators: ["\n## ", "\n### ", "\n\n", "\n", " "],
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function parseDayNumber(title: string): number | null {
  const match = title.match(/day\s*(\d+)/i);
  return match ? parseInt(match[1], 10) : null;
}

// ─── POST /api/ingest ─────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const formData = await req.formData();
  const password = formData.get("password") as string | null;

  console.log("[ingest] password received:", JSON.stringify(password));
  console.log("[ingest] INGEST_PASSWORD env:", JSON.stringify(process.env.INGEST_PASSWORD));

  if (password !== process.env.INGEST_PASSWORD) {
    console.error("[ingest] 401 — password mismatch");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const files = formData.getAll("files[]") as File[];
  if (!files || files.length === 0) {
    return NextResponse.json({ error: "No files provided" }, { status: 400 });
  }

  const results: Array<{
    filename: string;
    chunks: number;
    skipped: number;
    error?: string;
  }> = [];

  for (const file of files) {
    try {
      const text   = await file.text();
      const title  = file.name.replace(/\.(md|txt)$/, "");
      const dayNum = parseDayNumber(title);
      const chunks = await splitter.splitText(text);

      console.log(`[ingest] "${title}" — ${chunks.length} chunks, dayNum=${dayNum}`);

      let inserted = 0;
      let skipped  = 0;

      const BATCH = 10;
      for (let i = 0; i < chunks.length; i += BATCH) {
        const batch   = chunks.slice(i, i + BATCH);

        console.log(`[ingest] "${title}" — embedding batch ${i}–${i + batch.length - 1}`);
        const vectors = await embeddings.embedDocuments(batch);
        console.log(`[ingest] "${title}" — embedding OK, dim=${vectors[0]?.length}`);

        const rows = batch.map((chunk, j) => ({
          content:       chunk,
          embedding:     vectors[j],
          lecture_title: title,
          day_number:    dayNum,
          chunk_index:   i + j,
          content_hash:  sha256(chunk),
        }));

        console.log(`[ingest] "${title}" — upserting batch ${i} (${rows.length} rows)`);
        const { error } = await supabaseAdmin
          .from("documents")
          .upsert(rows, { onConflict: "content_hash", ignoreDuplicates: true });

        if (error) {
          console.error(`[ingest] UPSERT FAILED for "${title}" batch ${i}:`, JSON.stringify(error));
          results.push({
            filename: file.name,
            chunks:   inserted,
            skipped:  skipped + batch.length,
            error:    `DB error (batch ${i}): [${error.code}] ${error.message} — ${error.details ?? ""}`,
          });
          inserted = -1;
          break;
        } else {
          inserted += batch.length;
          console.log(`[ingest] "${title}" — batch ${i} upserted OK, total inserted=${inserted}`);
        }
      }

      if (inserted !== -1) {
        console.log(`[ingest] "${title}" — DONE: ${inserted} inserted, ${skipped} skipped`);
        results.push({ filename: file.name, chunks: inserted, skipped });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      const stack   = err instanceof Error ? err.stack : "";
      console.error(`[ingest] EXCEPTION for "${file.name}":`, message);
      console.error(stack);
      results.push({ filename: file.name, chunks: 0, skipped: 0, error: message });
    }
  }

  return NextResponse.json({ results });
}

// ─── GET /api/ingest ─────────────────────────────────────────────────────────
// Returns a summary of what is currently in the knowledge base

export async function GET() {
  const { data, error } = await supabaseAdmin
    .from("kb_summary")
    .select("*");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ lectures: data });
}

// ─── DELETE /api/ingest ───────────────────────────────────────────────────────
// Removes all chunks for a given lecture title
// Body: { lecture_title: string, password: string }

export async function DELETE(req: NextRequest) {
  const body = await req.json();

  if (body.password !== process.env.INGEST_PASSWORD) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { error } = await supabaseAdmin
    .from("documents")
    .delete()
    .eq("lecture_title", body.lecture_title);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true, lecture_title: body.lecture_title });
}
