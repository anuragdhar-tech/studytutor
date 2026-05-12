-- =============================================================
-- Run this once in Supabase SQL Editor (Dashboard → SQL Editor)
-- =============================================================

-- Enable pgvector extension
create extension if not exists vector;

-- Main documents table
create table if not exists documents (
  id          uuid primary key default gen_random_uuid(),
  content     text not null,
  embedding   vector(1536),
  lecture_title text not null,
  day_number  int,
  chunk_index int not null default 0,
  content_hash text unique not null,   -- sha256 of content; prevents duplicate chunks
  created_at  timestamptz default now()
);

-- IVFFlat index for fast cosine similarity search
-- lists=100 is appropriate for up to ~1M rows; fine for this use case
create index if not exists documents_embedding_idx
  on documents using ivfflat (embedding vector_cosine_ops)
  with (lists = 100);

-- Index for filtering by lecture
create index if not exists documents_lecture_idx on documents (lecture_title);

-- Drop and recreate — required when changing the return type signature
drop function if exists match_documents(vector, integer, jsonb);

-- Helper function used by LangChain SupabaseVectorStore
-- Returns documents ordered by cosine similarity to a query embedding.
-- The `metadata` jsonb column is required by @langchain/community SupabaseVectorStore —
-- it maps resp.metadata → doc.metadata; individual columns (lecture_title etc.) are
-- packed into that object so retriever.ts can still read doc.metadata.lecture_title.
create or replace function match_documents (
  query_embedding vector(1536),
  match_count     int default 6,
  filter          jsonb default '{}'
)
returns table (
  id         uuid,
  content    text,
  metadata   jsonb,
  embedding  vector(1536),
  similarity float
)
language plpgsql
as $$
begin
  return query
  select
    d.id,
    d.content,
    jsonb_build_object(
      'lecture_title', d.lecture_title,
      'day_number',    d.day_number,
      'chunk_index',   d.chunk_index
    ) as metadata,
    d.embedding,
    1 - (d.embedding <=> query_embedding) as similarity
  from documents d
  where
    case
      when filter->>'lecture_title' is not null
        then d.lecture_title = filter->>'lecture_title'
      else true
    end
  order by d.embedding <=> query_embedding
  limit match_count;
end;
$$;

-- View: summary of what is in the knowledge base (used by /ingest UI)
create or replace view kb_summary as
  select
    lecture_title,
    day_number,
    count(*)        as chunk_count,
    max(created_at) as last_updated
  from documents
  group by lecture_title, day_number
  order by day_number asc nulls last, lecture_title asc;
