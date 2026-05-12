# Contributing to StudyTutor

Thank you for your interest in contributing. StudyTutor is a personal learning tool built in public — contributions that make it more useful for learners of all kinds are welcome.

---

## Before you start

Read [CODEBASE.md](CODEBASE.md) first. It covers the architecture, every file's responsibility, all API routes, data storage, and known limitations. Understanding the system before proposing changes saves everyone time.

---

## What makes a good contribution

Good contributions are **focused, well-scoped, and don't change what's already working**. The best contributions:

- Fix a documented limitation (see CODEBASE.md → Known Limitations)
- Add a clearly useful feature that doesn't break existing flows
- Improve documentation, comments, or test coverage
- Improve accessibility or mobile experience

The following are **out of scope** for contributions:
- Changing the core RAG architecture or LangGraph pipeline without discussion first
- Adding new npm packages without a clear justification (keep the dependency footprint small)
- Dark mode (the warm academic aesthetic is intentional)
- Multi-user / auth systems (this is a personal tool by design) - Open for discussion

---

## Good first contributions

These are well-scoped, clearly defined, and don't require deep knowledge of the full system.

### 1. PDF ingestion — text-based PDFs (Level 1)

**What it is:** The ingest page currently only accepts `.md` and `.txt`. Most learners have PDFs. Text-based PDFs (digitally generated, not scanned) have extractable text and can be chunked directly.

**What to build:**
- Accept `.pdf` in the `react-dropzone` file filter in `app/library/page.tsx`
- Add server-side text extraction in `app/api/ingest/route.ts` using `pdfjs-dist` (already a common dependency — prefer this over `pdf-parse` which has a known security issue)
- Extract text page by page, join with double newlines, then pass through the existing `RecursiveCharacterTextSplitter` pipeline unchanged
- Handle the case where a PDF has no extractable text (scanned) — return a clear error message rather than ingesting empty chunks

**Acceptance criteria:**
- A text-based PDF ingests correctly and its chunks are retrievable in chat
- A scanned PDF returns a helpful error: "This PDF appears to be scanned or image-based. Please extract the text manually and upload as .md"
- Re-uploading the same PDF is idempotent (existing content_hash dedup handles this)
- No changes to the LangGraph pipeline, retriever, or query route

---

### 2. PDF ingestion — scanned / handwritten PDFs (Level 2)

**What it is:** For image-based PDFs (handwritten notes, scanned documents), text extraction fails. A vision model pipeline is needed.

**What to build:**
- A separate API route `/api/ingest/vision` that accepts a PDF
- Converts each page to an image (using `pdfjs-dist` canvas rendering or `pdf2pic`)
- Sends each page image to a vision-capable model (GPT-4o vision or Claude) with a prompt: *"Transcribe the text content of this page accurately. If there are diagrams, describe them concisely in words. Format output as clean markdown."*
- The transcribed markdown is then passed to the standard ingestion pipeline

**Note:** This is more expensive — approximately $0.01-0.05 per page depending on the model. The UI should warn the user before processing.

**This is a more complex contribution** — open an issue to discuss the approach before building.

---

### 3. Streaming responses

**What it is:** Currently the query route waits for the full LLM response before sending anything to the browser. For long revise or interview responses this feels slow (3-6 seconds of blank waiting).

**What to build:**
- Switch `app/api/query/route.ts` to use Vercel AI SDK's streaming response
- The `ai` package is already in `package.json` — use `StreamingTextResponse`
- Update `app/page.tsx` to use `useChat` or a manual `ReadableStream` reader
- Source citations (`sources`) need to be returned alongside the stream — send them as a custom header or in a final stream chunk

**Acceptance criteria:**
- Text appears incrementally as it is generated
- Source citation chips still appear after the response completes
- IndexedDB save still triggers correctly after stream completion
- No change to LangGraph pipeline or retriever

---

### 4. Document title editing

**What it is:** When a document is ingested, its title is taken from the filename. Users can't rename it without re-uploading. The library UI should support renaming.

**What to build:**
- In `app/library/page.tsx`, add an inline edit for each document title in the indexed list
- Add a `PATCH /api/ingest` route that updates `lecture_title` for all chunks matching a given title
- Use the existing Supabase admin client
- Auth: same password pattern as DELETE

---

### 5. Document tags / categories

**What it is:** As the knowledge base grows, users may want to filter queries to a specific subject or module rather than searching across everything.

**What to build:**
- Add a `tags` text array column to the `documents` table
- Allow tags to be set during ingestion (UI: tag input field in the library)
- Expose a tag filter in the chat UI (optional dropdown above the input)
- Pass the selected tag as a filter to `retrieveContext()` — the `match_documents` function already supports a `filter` JSONB parameter

---

## Contribution workflow

1. **Open an issue first** for anything beyond small bug fixes. Describe what you want to build and why. This prevents wasted effort on work that won't be merged.

2. **Fork the repo** and create a branch: `git checkout -b feature/pdf-ingestion`

3. **Read CODEBASE.md** and understand the files you'll touch before writing code.

4. **Keep changes focused.** One feature or fix per PR. Don't refactor unrelated code.

5. **Test manually** — there are no automated tests yet. Describe what you tested in your PR description.

6. **Update documentation** — if you add a feature, update README.md and CODEBASE.md to reflect it.

7. **Open a pull request** with:
   - What the change does
   - Why it's needed
   - How you tested it
   - Any known limitations or follow-up work

---

## Code style

- TypeScript throughout — no `any` types unless genuinely unavoidable
- Inline styles in React components (consistent with existing pattern — no CSS modules or Tailwind)
- No new npm packages without justification in the PR description
- Server-side code in `app/api/` and `lib/` — no browser APIs
- Browser-side code in `app/page.tsx` and `app/library/page.tsx` — no server-only imports
- Keep `lib/` files single-responsibility — one concern per file

---

## Questions

Open an issue with the `question` label. Response time is best-effort.

---

## License

By contributing, you agree that your contributions will be licensed under the Apache 2.0 licence that covers this project.
