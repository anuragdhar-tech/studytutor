import { SupabaseVectorStore } from "@langchain/community/vectorstores/supabase";
import { embeddings } from "./embeddings";
import { supabaseAdmin } from "./supabase";

// Returns a LangChain retriever that searches the Supabase documents table
// k: number of chunks to retrieve per query (6 gives good context without overloading the prompt)
export function getRetriever(k: number = 6) {
  const vectorStore = new SupabaseVectorStore(embeddings, {
    client: supabaseAdmin,
    tableName: "documents",
    queryName: "match_documents",
  });

  return vectorStore.asRetriever({ k });
}

// Retrieve chunks and format them as a single context string for the LLM prompt
// Also returns source lecture titles so the UI can show citation chips
export async function retrieveContext(query: string, k: number = 6): Promise<{
  context: string;
  sources: string[];
}> {
  const retriever = getRetriever(k);
  const docs = await retriever.invoke(query);

  if (docs.length === 0) {
    return { context: "", sources: [] };
  }

  const context = docs
    .map(
      (doc, i) =>
        `[Chunk ${i + 1} — ${doc.metadata?.lecture_title ?? "Unknown lecture"}]\n${doc.pageContent}`
    )
    .join("\n\n---\n\n");

  const sources = Array.from(
    new Set(
      docs
        .map((d) => d.metadata?.lecture_title as string)
        .filter(Boolean)
    )
  );

  return { context, sources };
}
