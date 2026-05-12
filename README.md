# StudyTutor

[![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)
[![Next.js](https://img.shields.io/badge/Next.js-14-black?logo=next.js)](https://nextjs.org)
[![Supabase](https://img.shields.io/badge/Supabase-pgvector-3ECF8E?logo=supabase)](https://supabase.com)
[![OpenAI](https://img.shields.io/badge/OpenAI-gpt--4o--mini-412991?logo=openai)](https://platform.openai.com)

**Your personal AI-powered study tutor — grounded in your own notes and documents.**

StudyTutor is an open-source RAG (Retrieval-Augmented Generation) application that turns your uploaded notes and documents into an interactive AI tutor. Ask questions, revise concepts, and drill for interviews — every answer is grounded in your own material, with citations showing exactly which document it came from.

Built for serious learners: professionals doing bootcamps, certifications, executive courses, or anyone who wants to go deeper than passive reading.

---

## What it does

You upload your notes as `.md` or `.txt` files. StudyTutor chunks and embeds them into a vector database. You then interact with your knowledge base in three modes:

- **Q&A** — Ask direct questions. Get precise answers grounded in your documents.
- **Revise** — Request a structured revision summary of any topic, with follow-up questions to test your understanding.
- **Interview Drill** — The AI becomes your interviewer. It asks questions, evaluates your answers, and probes deeper.

Every answer shows citation chips — small tags showing which document the answer was pulled from. The knowledge base grows every time you add a document. By the end of a course, you have a fully queryable personal knowledge base covering everything you've studied.

---

## Demo

> *"What is the difference between TF-IDF and Word2Vec?"*
> → Precise answer drawn from your lecture notes, with source citations.

> *"Revise self-attention mechanisms"*
> → Structured summary: what it is, how it works, why it matters, one gotcha, plus 3 follow-up questions.

> *"Interview me on transformer architecture"*
> → AI asks a senior-level question, evaluates your answer, follows up.

---

## Tech stack

| Layer | Technology | Why |
|---|---|---|
| Frontend + API | Next.js 14 (App Router) | Single repo for UI and backend, Vercel-native |
| Vector database | Supabase (pgvector) | Free tier, SQL-based, persistent across deploys |
| Embeddings | OpenAI `text-embedding-3-small` | Best cost/quality ratio for semantic search |
| LLM | OpenAI `gpt-4o-mini` | Fast, cheap, excellent at instruction-following |
| RAG orchestration | LangChain.js | Chunking, embedding, retrieval pipeline |
| Agent routing | LangGraph.js | Mode-switching (Q&A / Revise / Interview) as a state graph |
| Chat history | IndexedDB (browser-native) | No backend needed, persists across page loads |
| Deployment | Vercel (Hobby — free) | Zero config with Next.js |

---

## Prerequisites

Before you begin, you need accounts and API keys for:

- **Node.js 18+** — [nodejs.org](https://nodejs.org)
- **OpenAI API key** — [platform.openai.com](https://platform.openai.com) → API Keys (5$ is sufficient for 6 months for personal use)
- **Supabase project** — [supabase.com](https://supabase.com) → New project (free tier)
- **Vercel account** (for deployment) — [vercel.com](https://vercel.com) (free)
- **GitHub account** (for Vercel deployment) — [github.com](https://github.com)

### Getting your API keys

**OpenAI:**
1. Go to [platform.openai.com/api-keys](https://platform.openai.com/api-keys)
2. Click "Create new secret key"
3. Copy it immediately — it won't be shown again
4. Add a small usage limit under Billing → Usage limits (recommended: $5/month cap for personal use)

**Supabase:**
1. Create a new project at [supabase.com](https://supabase.com)
2. Go to Project Settings → API
3. Copy: Project URL, anon/public key, service_role key (keep this secret)

---

## Getting started

### 1. Clone and install

```bash
git clone https://github.com/anuragdhar-tech/studytutor.git
cd studytutor
npm install
```

### 2. Configure environment variables

```bash
cp .env.local.example .env.local
```

Open `.env.local` and fill in all values:

```env
# OpenAI
OPENAI_API_KEY=sk-...

# Supabase
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key

# App identity
NEXT_PUBLIC_APP_NAME=StudyTutor

# Ingest password (protects the /library page)
INGEST_PASSWORD=choose-a-strong-password
```

### 3. Set up Supabase

1. Go to your Supabase project → SQL Editor
2. Open `scripts/setup-db.sql` from this repo
3. Paste the entire contents and click Run
4. This creates the `documents` table, vector index, `match_documents` function, and `kb_summary` view — run it once, never again

### 4. Run locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) — you should see the StudyTutor interface.

### 5. Add your first document

1. Go to [http://localhost:3000/library](http://localhost:3000/library)
2. Enter your ingest password
3. Drag and drop a `.md` or `.txt` file (your notes, a summary, any text document)
4. Click "Add to library" — chunks are embedded and indexed in seconds
5. Go back to the chat and ask a question

---

## Weekly workflow

This app is designed to grow with you. Each week:

1. Write or generate your notes for that week's material as a `.md` file
2. Go to `/library`, upload the file
3. It's immediately queryable alongside everything you've already added

The knowledge base is cumulative. By week 10 of a course, you're querying across all 10 weeks simultaneously.

---

## Deploying to Vercel

```bash
# 1. Push to GitHub
git add .
git commit -m "Initial commit"
git push origin main

# 2. Go to vercel.com → New Project → Import from GitHub
# 3. Add all environment variables from .env.local in the Vercel dashboard
# 4. Deploy — done
```

Your app is live. Share the URL with no one (it has no auth on the query endpoint) — this is a personal tool.

---

## Cost estimate

For personal use, this costs almost nothing:

| Item | Cost |
|---|---|
| Vercel Hobby tier | Free |
| Supabase free tier (500MB, pgvector) | Free |
| Embedding a lecture note (~5k tokens, weekly) | ~$0.0001 |
| Queries (~30/day, gpt-4o-mini) | ~$0.30/month |
| **Total monthly** | **< $1** |

---

## Customization

### Change the app name
Set `NEXT_PUBLIC_APP_NAME` in `.env.local` and restart the dev server. The name propagates to the sidebar, page title, and all UI copy automatically.

### Use for any subject
StudyTutor is subject-agnostic. Upload notes from any course, certification, or self-study project. The AI tutor persona adapts to whatever documents you provide.

### Supported document formats
Currently: `.md` and `.txt` files.
PDF support (text-based PDFs) is a planned contribution — see [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Project structure

```
/app
  /api
    /ingest/route.ts    — chunk, embed, upsert to Supabase
    /query/route.ts     — RAG pipeline via LangGraph
  /library/page.tsx     — document management UI
  /page.tsx             — main chat UI
/lib
  /supabase.ts          — Supabase client (public + admin)
  /embeddings.ts        — OpenAI embedding wrapper
  /retriever.ts         — LangChain retriever over Supabase pgvector
  /graph.ts             — LangGraph: Q&A / Revise / Interview nodes
  /indexeddb.ts         — Browser chat history persistence
/scripts
  /setup-db.sql         — One-time Supabase database setup
```

See [CODEBASE.md](CODEBASE.md) for a complete technical walkthrough.

---

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines, good first issues, and the contribution workflow.

---

## License

Apache 2.0 — see [LICENSE](LICENSE).
