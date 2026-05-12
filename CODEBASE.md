# StudyTutor — Codebase Documentation

This document is for developers who want to understand, extend, or contribute to StudyTutor. It covers intent, architecture, data flow, every API route, and known limitations.

---

## What this product does

StudyTutor is a RAG (Retrieval-Augmented Generation) application. Users upload notes and documents — the app chunks and embeds them into a Supabase vector database. When a user asks a question, the app embeds the question, finds the most semantically similar document chunks, injects them into an LLM prompt as context, and returns a grounded answer with source citations.

It is intentionally personal and subject-agnostic. The same codebase works for an AI bootcamp student, a bar exam candidate, or someone studying for a professional certification. The only configuration needed is the app name in the environment variables.

---

## Architecture overview

```
User
  │
  ├─ Chat UI (app/page.tsx)
  │     ├─ Three modes: Q&A / Revise / Interview Drill
  │     ├─ Chat history: IndexedDB (browser, lib/indexeddb.ts)
  │     └─ Suggestions: fetched from /api/ingest, dynamically templated
  │
  ├─ Library UI (app/library/page.tsx)
  │     ├─ Password-gated document upload
  │     ├─ Drag-and-drop .md and .txt files
  │     └─ Shows indexed document list with chunk counts
  │
  └─ API Layer (Next.js App Router)
        │
        ├─ POST /api/ingest
        │     ├─ RecursiveCharacterTextSplitter (LangChain)
        │     ├─ OpenAI text-embedding-3-small
        │     └─ Supabase upsert (deduped by SHA-256 hash)
        │
        └─ POST /api/query
              └─ LangGraph pipeline
                    ├─ retrieve node: embed query → Supabase similarity search
                    ├─ router: reads mode field → routes to correct node
                    ├─ qa / revise / interview nodes: each has own system prompt
                    └─ gpt-4o-mini → answer + source list
```

---

## File-by-file reference

### `lib/supabase.ts`
Creates two Supabase clients from environment variables:
- **Public client** (`supabase`): uses the anon key. Safe for browser and server components. Read operations only.
- **Admin client** (`supabaseAdmin`): uses the service role key. Server-side only. Used for all writes (ingestion, deletion). Never exposed to the browser.

The separation matters: the service role key bypasses Supabase Row Level Security. If it leaked to the browser, any user could read or delete all documents.

### `lib/embeddings.ts`
A thin wrapper around LangChain's `OpenAIEmbeddings` configured to use `text-embedding-3-small`. This model produces 1536-dimension vectors. It costs approximately $0.00002 per 1,000 tokens — negligible at personal use scale.

This module is imported by both the ingestion route (to embed document chunks) and the retriever (to embed user queries). Using the same model for both is essential — embedding model consistency is a hard requirement for similarity search to work correctly.

### `lib/retriever.ts`
Builds a LangChain `SupabaseVectorStore` retriever that calls the `match_documents` SQL function in Supabase. The key export is `retrieveContext(query, k)` which:
1. Embeds the query using `lib/embeddings.ts`
2. Calls `match_documents` via the vector store
3. Returns the top-k chunks formatted as a context block
4. Returns the list of unique source document titles for citation display

Default `k = 6` — retrieves 6 chunks per query. This balances context richness against prompt length. Increasing k gives more context but increases token cost and can dilute relevance.

### `lib/graph.ts`
The core LangGraph pipeline. This is where the three interaction modes are defined and routed.

**State shape:**
```typescript
interface GraphState {
  query: string
  mode: "qa" | "revise" | "interview"
  history: Array<{ role: "user" | "assistant"; content: string }>
  context: string      // retrieved chunks, injected by retrieve node
  sources: string[]    // lecture titles from retrieval
  answer: string       // LLM output
}
```

**Graph structure:**
```
START → retrieve → [router] → qa / revise / interview → END
```

The router reads `state.mode` and returns the node name as a string. LangGraph's `addConditionalEdges` maps that string to the correct node.

**System prompts:** Each mode has its own system prompt in `SYSTEM_PROMPTS`. The Q&A prompt asks for direct grounded answers. The revise prompt asks for structured summaries with follow-up questions. The interview prompt instructs the LLM to act as a technical interviewer — one question at a time, evaluate, follow up.

**LLM config:** `gpt-4o-mini`, temperature 0.3 (low for factual accuracy, slight flexibility for interview creativity). `streaming: false` — the current implementation waits for the full response. Streaming is a known improvement path (see Limitations).

### `lib/indexeddb.ts`
All browser-side chat history persistence. Exports four functions:
- `initDB()` — opens (or creates) the IndexedDB database. Uses a module-level singleton promise so multiple calls don't open multiple connections.
- `saveConversation(conv)` — upserts a conversation. Enforces the 50-conversation cap by deleting the oldest when exceeded.
- `getConversations()` — returns all conversations sorted newest-first via the `updatedAt` index.
- `deleteConversation(id)` — removes a conversation by id.

**Schema:**
```
Database: agenticai_kb (version 1)
Store:    conversations
Key path: id (string, UUID via crypto.randomUUID())
Index:    updatedAt (non-unique) — used for sorting and oldest-deletion
```

**Limits enforced in code:**
- Maximum 50 conversations stored total
- Maximum 20 messages per conversation (oldest trimmed)
- Only last 10 messages sent as API context (token budget management)

**SSR safety:** All functions check `typeof window === "undefined"` and bail out immediately. This prevents Next.js server-side rendering from attempting IndexedDB calls.

### `app/api/ingest/route.ts`
Three HTTP methods on the same route.

**POST** — the ingestion pipeline:
1. Validates password against `INGEST_PASSWORD` env var
2. Reads each uploaded file as text
3. Splits using `RecursiveCharacterTextSplitter` with chunk size ~2000 chars, overlap ~320 chars, splitting preferentially on markdown headings (`\n## `, `\n### `, `\n\n`)
4. Embeds chunks in batches of 10 (rate limit safety)
5. Upserts to Supabase with `onConflict: "content_hash"` — SHA-256 of the chunk content. Re-uploading the same file is safe and idempotent.
6. Parses `day_number` from the filename using `/day\s*(\d+)/i`
7. Returns per-file results: chunks indexed, chunks skipped (duplicates), any errors

**GET** — returns the `kb_summary` view: lecture titles, day numbers, chunk counts, last updated timestamps. Used by the library UI and by the suggestion generator on the chat page.

**DELETE** — removes all chunks for a given `lecture_title`. Requires password in the JSON body.

### `app/api/query/route.ts`
Single POST endpoint. Validates request shape, enforces mode whitelist, sanitises history to last 10 turns, calls `runGraph()` from `lib/graph.ts`, returns `{ answer, sources }`.

Input validation catches: missing query, invalid mode (falls back to "qa"), malformed history entries (filtered by type guards). Errors from the graph return a 500 with a detail field.

### `app/page.tsx`
The main chat interface. Key state:
- `messages` — current conversation message array
- `mode` — current interaction mode, drives routing and suggestions
- `input` — textarea value
- `loading` — disables send button, shows thinking animation
- `conversations` — IndexedDB history list (sidebar)
- `activeConvId` — which conversation is currently active
- `activeConversationTitle` — shown in the top bar (null = show mode name)
- `suggestions` — dynamically generated from document titles

**Suggestion generation** (`buildSuggestions`): fetches document titles from `GET /api/ingest`, cleans each title via `cleanTitle()`, randomly samples up to 4 titles, picks a random template from the current mode's template pool, fills `{topic}`. Falls back to hardcoded suggestions if the API fails or returns empty.

**`cleanTitle()`** — strips day prefixes, session date prefixes, trailing suffixes (lecture/notes/session/class/recording), internal underscores/dashes, and applies title-case. Returns null for results under 3 characters.

**Conversation restoration**: when a history item is clicked, messages are restored from IndexedDB and rendered. Subsequent sends use the restored `activeConvId`, continuing the same conversation record. Only the last 10 messages are sent as API context regardless of how many are displayed.

### `app/library/page.tsx`
Document management UI. Password-gated with local state (not a real auth system — suitable for personal deployment only).

Key behaviours:
- Tab switcher between paste-text and file-upload modes
- Drag-and-drop via `react-dropzone`
- File list preview with per-file remove
- POST to `/api/ingest` with `multipart/form-data`
- Results display per file after ingestion
- Indexed document list fetched from `GET /api/ingest`
- Per-document delete via `DELETE /api/ingest`

### `scripts/setup-db.sql`
One-time setup. Run once in Supabase SQL Editor. Creates:
- `vector` extension (pgvector)
- `documents` table with `vector(1536)` column
- IVFFlat index for cosine similarity (lists=100, appropriate for up to ~1M rows)
- `match_documents` function — called by LangChain's SupabaseVectorStore. Returns documents ordered by cosine similarity to a query embedding, with optional `lecture_title` filter.
- `kb_summary` view — aggregates chunk counts and last-updated timestamps per document, used by the library UI and suggestion generator

---

## API routes

### `POST /api/ingest`
**Auth:** `password` field in form data must match `INGEST_PASSWORD` env var.
**Input:** `multipart/form-data` — `files[]` (File objects), `password` (string)
**Returns:** `{ results: Array<{ filename, chunks, skipped, error? }> }`
**Idempotent:** Yes — SHA-256 content hash prevents duplicate chunks on re-upload.

### `GET /api/ingest`
**Auth:** None.
**Input:** None.
**Returns:** `{ lectures: Array<{ lecture_title, day_number, chunk_count, last_updated }> }`

### `DELETE /api/ingest`
**Auth:** `password` in JSON body.
**Input:** `application/json` — `{ lecture_title: string, password: string }`
**Returns:** `{ deleted: true, lecture_title: string }`

### `POST /api/query`
**Auth:** None — personal tool, no public auth.
**Input:** `application/json` — `{ query: string, mode: "qa"|"revise"|"interview", history: Array<{role, content}> }`
**Returns:** `{ answer: string, sources: string[] }`
**Error:** `{ error: string, detail?: string }` with HTTP 400 or 500.

---

## Data storage

### Supabase — `documents` table

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | Auto-generated primary key |
| `content` | text | The chunk text |
| `embedding` | vector(1536) | OpenAI text-embedding-3-small output |
| `lecture_title` | text | Filename without extension |
| `day_number` | int | Parsed from filename, nullable |
| `chunk_index` | int | Position within source document |
| `content_hash` | text | SHA-256 of content — unique constraint |
| `created_at` | timestamptz | Auto-set on insert |

### Browser — IndexedDB

Conversation history only. Schema documented in `lib/indexeddb.ts` section above. Not synced to any server. Cleared if user clears site data in browser settings.

### No file storage

Uploaded files are read into memory, processed, and discarded. The original files are never stored server-side — only the extracted chunks and their embeddings live in Supabase.

---

## Known limitations and improvement paths

### No streaming
The `/api/query` route returns the full LLM response before the UI renders anything. For short answers this is fine (1-2 seconds). For long revise or interview responses it can feel slow (3-6 seconds). Fix: switch to Vercel AI SDK `StreamingTextResponse` and `useChat` on the frontend. The `ai` package is already in `package.json`.

### `/api/query` has no authentication
Anyone who knows the Vercel URL can send queries and consume your OpenAI credits. For personal use on a private URL this is acceptable. Fix for shared/public deployment: add NextAuth or Supabase Auth and protect the route with a session check.

### Password protection is minimal
`INGEST_PASSWORD` is a plaintext string comparison — not hashed, not rate-limited. Fine for personal use. Not suitable if the app is publicly accessible.

### Conversation history is browser-only
IndexedDB is per-browser. Switching browsers or clearing site data loses history. The knowledge base (Supabase) persists — only the conversation history is local. Fix: store conversations in Supabase and load on mount.

### PDF ingestion not supported
Only `.md` and `.txt` files can be ingested. Text-based PDFs are a logical next step — see CONTRIBUTING.md for the spec.

### LangGraph version sensitivity
`@langchain/langgraph` moves fast. The `StateGraph` channel definition syntax matches v0.2.x. If upgrading breaks `lib/graph.ts`, check the LangGraph JS changelog first.

### IVFFlat index and small datasets
The IVFFlat index performs best with hundreds of rows or more. With fewer rows it falls back to a sequential scan — still correct, just slower. At personal use scale (200-500 chunks) this makes no practical difference.

---

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `OPENAI_API_KEY` | Yes | OpenAI API key for embeddings and LLM |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Supabase anon/public key |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Supabase service role key (server-side only) |
| `INGEST_PASSWORD` | Yes | Password protecting the /library page |
| `NEXT_PUBLIC_APP_NAME` | No | App display name — defaults to "StudyTutor" |

`NEXT_PUBLIC_` variables are embedded at build time by Next.js. After changing them in `.env.local`, restart the dev server (`npm run dev`) for changes to take effect.

---

## Setup checklist

```
□ Clone repo, run npm install
□ Copy .env.local.example to .env.local, fill all values
□ Run scripts/setup-db.sql in Supabase SQL Editor (one time only)
□ npm run dev
□ Visit /library — add first document
□ Visit / — ask first question
□ Push to GitHub → import in Vercel → add env vars → deploy
```
