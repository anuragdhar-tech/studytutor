"use client";

import { useState, useEffect, useCallback } from "react";
import { useDropzone } from "react-dropzone";
import Link from "next/link";

// ─── Types ────────────────────────────────────────────────────────────────────

interface KBEntry {
  lecture_title: string;
  day_number: number | null;
  chunk_count: number;
  last_updated: string;
}

interface IngestResult {
  filename: string;
  chunks: number;
  skipped: number;
  error?: string;
}

// ─── Component ────────────────────────────────────────────────────────────────

const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "StudyTutor";

export default function IngestPage() {
  const [password, setPassword]       = useState("");
  const [authed, setAuthed]           = useState(false);
  const [kb, setKb]                   = useState<KBEntry[]>([]);
  const [files, setFiles]             = useState<File[]>([]);
  const [results, setResults]         = useState<IngestResult[]>([]);
  const [loading, setLoading]         = useState(false);
  const [kbLoading, setKbLoading]     = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [hoveredDelete, setHoveredDelete] = useState<string | null>(null);

  const loadKB = useCallback(async () => {
    setKbLoading(true);
    try {
      const res = await fetch("/api/ingest");
      const data = await res.json();
      setKb(data.lectures ?? []);
    } catch {
      // silently fail — KB will show empty
    } finally {
      setKbLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authed) loadKB();
  }, [authed, loadKB]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: { "text/markdown": [".md"], "text/plain": [".txt"] },
    onDrop: (accepted) => setFiles((prev) => [...prev, ...accepted]),
  });

  const removeFile = (name: string) =>
    setFiles((prev) => prev.filter((f) => f.name !== name));

  const handleIngest = async () => {
    if (!files.length || loading) return;
    setLoading(true);
    setResults([]);

    const formData = new FormData();
    formData.append("password", password);
    files.forEach((f) => formData.append("files[]", f));

    try {
      const res  = await fetch("/api/ingest", { method: "POST", body: formData });
      const data = await res.json();
      setResults(data.results ?? []);
      setFiles([]);
      await loadKB();
    } catch {
      setResults([{ filename: "Upload", chunks: 0, skipped: 0, error: "Network error — check console." }]);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (lectureTitle: string) => {
    if (!confirm(`Remove all chunks for "${lectureTitle}"? This cannot be undone.`)) return;
    setDeleteTarget(lectureTitle);
    try {
      await fetch("/api/ingest", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lecture_title: lectureTitle, password }),
      });
      await loadKB();
    } finally {
      setDeleteTarget(null);
    }
  };

  const totalChunks = kb.reduce((a, e) => a + e.chunk_count, 0);

  // ── Password gate ─────────────────────────────────────────────────────────

  if (!authed) {
    return (
      <div style={gate.wrap}>
        <div style={gate.card}>
          <div style={gate.brand}>{APP_NAME}</div>
          <h1 style={gate.title}>Knowledge Base</h1>
          <p style={gate.sub}>Enter your ingest password to manage lecture notes.</p>
          <input
            type="password"
            style={gate.input}
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && setAuthed(true)}
            autoFocus
          />
          <button style={gate.btn} onClick={() => setAuthed(true)}>
            Continue →
          </button>
          <Link href="/" style={gate.back}>← Back to chat</Link>
        </div>
      </div>
    );
  }

  // ── Main ingest UI ────────────────────────────────────────────────────────

  return (
    <div style={s.page}>
      {/* ── Sidebar (static, visual consistency) */}
      <aside style={s.sidebar}>
        <div style={s.sidebarTop}>
          {/* Logo */}
          <div style={s.logoSection}>
            <div style={s.logoAvatar}>S</div>
            <div>
              <div style={s.logoText}>{APP_NAME}</div>
              <div style={s.logoTagline}>Intellectual Sanctuary</div>
            </div>
          </div>

          {/* New Chat button */}
          <Link href="/" style={s.newChatBtn}>
            <span className="material-symbols-outlined" style={{ fontSize: 16 }}>chat</span>
            New Chat
          </Link>

          {/* Mode nav */}
          <nav style={s.nav}>
            {[
              { label: "Q&A", icon: "quiz" },
              { label: "Revise", icon: "auto_stories" },
              { label: "Interview Drill", icon: "record_voice_over" },
            ].map((item) => (
              <Link key={item.label} href="/" style={s.navBtn}>
                <span className="material-symbols-outlined" style={{ fontSize: 18 }}>
                  {item.icon}
                </span>
                {item.label}
              </Link>
            ))}
          </nav>
        </div>

        {/* Sidebar footer — Add Document is active here */}
        <div style={s.sidebarBottom}>
          <div style={s.ingestLinkActive}>
            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>add_circle</span>
            Add Document
          </div>
        </div>
      </aside>

      {/* ── Content area */}
      <div style={s.content}>
        <header style={s.header}>
          <h1 style={s.pageTitle}>Your Library</h1>
          <p style={s.pageStats}>
            <b style={{ color: "#002D37" }}>{kb.length}</b> documents&nbsp;·&nbsp;
            <b style={{ color: "#002D37" }}>{totalChunks}</b> chunks indexed
          </p>
        </header>

        <div style={s.grid}>
          {/* ── Upload panel */}
          <section style={s.panel}>
            <h2 style={s.sectionTitle}>Add Document</h2>

            <div
              {...getRootProps()}
              style={{ ...s.dropzone, ...(isDragActive ? s.dropzoneActive : {}) }}
            >
              <input {...getInputProps()} />
              <span className="material-symbols-outlined" style={{ fontSize: 40, color: "#002D37", opacity: 0.5 }}>
                cloud_upload
              </span>
              <p style={s.dropText}>
                {isDragActive ? "Drop your .md files here…" : "Drag & drop .md or .txt files here"}
              </p>
              <p style={s.dropHint}>or click to browse — supports multiple files</p>
            </div>

            {files.length > 0 && (
              <div style={s.fileList}>
                {files.map((f) => (
                  <div key={f.name} style={s.fileItem}>
                    <span className="material-symbols-outlined" style={{ fontSize: 16, color: "#41484A" }}>description</span>
                    <span style={s.fileName}>{f.name}</span>
                    <span style={s.fileSize}>{(f.size / 1024).toFixed(1)} KB</span>
                    <button style={s.removeBtn} onClick={() => removeFile(f.name)} title="Remove">
                      <span className="material-symbols-outlined" style={{ fontSize: 16 }}>close</span>
                    </button>
                  </div>
                ))}
              </div>
            )}

            <button
              style={{ ...s.ingestBtn, ...(loading || !files.length ? s.ingestBtnDisabled : {}) }}
              onClick={handleIngest}
              disabled={loading || !files.length}
            >
              {loading
                ? "Ingesting…"
                : `Add to library${files.length > 0 ? ` (${files.length} file${files.length > 1 ? "s" : ""})` : ""}`}
            </button>

            {results.length > 0 && (
              <div style={s.results}>
                <h3 style={s.resultsTitle}>Results</h3>
                {results.map((r) => (
                  <div
                    key={r.filename}
                    style={{ ...s.resultItem, ...(r.error ? s.resultError : s.resultOk) }}
                  >
                    <span style={s.resultFile}>{r.filename}</span>
                    {r.error
                      ? <span style={s.resultBad}>⚠ {r.error}</span>
                      : <span style={s.resultGood}>
                          ✓ {r.chunks} chunks indexed{r.skipped > 0 ? `, ${r.skipped} skipped (duplicates)` : ""}
                        </span>
                    }
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* ── Indexed documents */}
          <section style={s.panel}>
            <h2 style={s.sectionTitle}>
              Indexed Documents
              {kbLoading && <span style={s.loading}> loading…</span>}
            </h2>

            {kb.length === 0 && !kbLoading && (
              <p style={s.empty}>No documents indexed yet. Add your first lecture note above.</p>
            )}

            <div style={s.kbList}>
              {kb.map((entry) => (
                <div key={entry.lecture_title} style={s.kbItem}>
                  <span className="material-symbols-outlined" style={{ fontSize: 18, color: "#1A434E", flexShrink: 0 }}>
                    description
                  </span>
                  <div style={s.kbLeft}>
                    <span style={s.kbTitle}>{entry.lecture_title}</span>
                    <span style={s.kbMeta}>
                      {entry.day_number ? `Day ${entry.day_number} · ` : ""}
                      {entry.chunk_count} chunks · updated {new Date(entry.last_updated).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                    </span>
                  </div>
                  <button
                    style={{
                      ...s.deleteBtn,
                      ...(hoveredDelete === entry.lecture_title ? s.deleteBtnHover : {}),
                    }}
                    onClick={() => handleDelete(entry.lecture_title)}
                    disabled={deleteTarget === entry.lecture_title}
                    onMouseEnter={() => setHoveredDelete(entry.lecture_title)}
                    onMouseLeave={() => setHoveredDelete(null)}
                    title="Remove from knowledge base"
                  >
                    {deleteTarget === entry.lecture_title
                      ? "…"
                      : <span className="material-symbols-outlined" style={{ fontSize: 16 }}>close</span>}
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const gate: Record<string, React.CSSProperties> = {
  wrap: {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "#FAF9F5",
    fontFamily: "'Inter', sans-serif",
  },
  card: {
    width: 380,
    background: "#FFFFFF",
    border: "1px solid #E8E2D2",
    borderRadius: 12,
    padding: 32,
    display: "flex",
    flexDirection: "column",
    gap: 14,
    boxShadow: "0 4px 24px rgba(26,67,78,0.08)",
  },
  brand: {
    fontFamily: "'Playfair Display', serif",
    fontSize: 28,
    fontWeight: 700,
    color: "#002D37",
  },
  title: {
    fontFamily: "'Playfair Display', serif",
    fontSize: 20,
    fontWeight: 600,
    color: "#1B1C1A",
  },
  sub: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 14,
    color: "#41484A",
    lineHeight: 1.6,
  },
  input: {
    padding: "12px 16px",
    borderRadius: 8,
    border: "1px solid #C1C8CA",
    background: "#FFFFFF",
    color: "#1B1C1A",
    fontFamily: "'Inter', sans-serif",
    fontSize: 14,
    outline: "none",
  },
  btn: {
    padding: "12px 24px",
    borderRadius: 9999,
    border: "none",
    background: "#002D37",
    color: "#FFFFFF",
    fontFamily: "'Inter', sans-serif",
    fontSize: 14,
    fontWeight: 600,
    cursor: "pointer",
  },
  back: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 13,
    color: "#41484A",
    textDecoration: "none",
    textAlign: "center" as const,
  },
};

const s: Record<string, React.CSSProperties> = {
  // ── Page shell
  page: {
    display: "flex",
    minHeight: "100vh",
    background: "#FAF9F5",
    fontFamily: "'Inter', sans-serif",
  },

  // ── Sidebar (mirrors page.tsx)
  sidebar: {
    width: 260,
    minWidth: 260,
    borderRight: "1px solid #C1C8CA",
    display: "flex",
    flexDirection: "column",
    background: "#F4F4F0",
    padding: "24px 12px 16px",
    position: "sticky" as const,
    top: 0,
    height: "100vh",
    alignSelf: "flex-start",
  },
  sidebarTop: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
  },
  sidebarBottom: {
    paddingTop: 12,
    borderTop: "1px solid #C1C8CA",
  },
  logoSection: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    marginBottom: 20,
    paddingLeft: 4,
  },
  logoAvatar: {
    width: 40,
    height: 40,
    borderRadius: "50%",
    background: "#002D37",
    color: "#FFFFFF",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 18,
    fontWeight: 700,
    fontFamily: "'Inter', sans-serif",
    flexShrink: 0,
  },
  logoText: {
    fontFamily: "'Playfair Display', serif",
    fontSize: 20,
    fontWeight: 700,
    color: "#002D37",
    lineHeight: 1.2,
  },
  logoTagline: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 11,
    color: "#41484A",
    marginTop: 1,
  },
  newChatBtn: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    width: "100%",
    padding: "10px 16px",
    borderRadius: 9999,
    border: "none",
    background: "#002D37",
    color: "#FFFFFF",
    fontFamily: "'Inter', sans-serif",
    fontSize: 14,
    fontWeight: 600,
    cursor: "pointer",
    marginBottom: 16,
    letterSpacing: "0.01em",
    textDecoration: "none",
    textAlign: "center" as const,
    boxSizing: "border-box" as const,
  },
  nav: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
    marginBottom: 8,
  },
  navBtn: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 16px",
    borderRadius: 9999,
    border: "none",
    background: "transparent",
    color: "#41484A",
    fontFamily: "'Inter', sans-serif",
    fontSize: 14,
    fontWeight: 600,
    cursor: "pointer",
    letterSpacing: "0.01em",
    textDecoration: "none",
  },
  ingestLinkActive: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 16px",
    borderRadius: 9999,
    background: "#FDC66B",
    color: "#765100",
    fontFamily: "'Inter', sans-serif",
    fontSize: 14,
    fontWeight: 600,
    cursor: "default",
    letterSpacing: "0.01em",
  },

  // ── Content area
  content: {
    flex: 1,
    padding: "32px 40px",
    overflowY: "auto" as const,
  },
  header: {
    marginBottom: 28,
  },
  pageTitle: {
    fontFamily: "'Playfair Display', serif",
    fontSize: 32,
    fontWeight: 700,
    color: "#002D37",
    marginBottom: 4,
  },
  pageStats: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 14,
    color: "#41484A",
  },

  // ── Grid
  grid: {
    display: "grid",
    gridTemplateColumns: "5fr 7fr",
    gap: 24,
    alignItems: "start",
  },
  panel: {
    background: "#FFFFFF",
    border: "1px solid #E8E2D2",
    borderRadius: 12,
    padding: 24,
    display: "flex",
    flexDirection: "column" as const,
    gap: 16,
    boxShadow: "0 4px 24px rgba(26,67,78,0.04)",
  },
  sectionTitle: {
    fontFamily: "'Playfair Display', serif",
    fontSize: 18,
    fontWeight: 600,
    color: "#1B1C1A",
  },

  // ── Dropzone
  dropzone: {
    border: "2px dashed #C1C8CA",
    borderRadius: 12,
    padding: "32px 24px",
    textAlign: "center" as const,
    cursor: "pointer",
    transition: "all 0.15s",
    display: "flex",
    flexDirection: "column" as const,
    alignItems: "center",
    gap: 8,
    background: "#FAF9F5",
  },
  dropzoneActive: {
    borderColor: "#002D37",
    background: "#F0EEE9",
  },
  dropText: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 15,
    color: "#1B1C1A",
    fontWeight: 500,
  },
  dropHint: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 13,
    color: "#41484A",
  },

  // ── File list
  fileList: {
    display: "flex",
    flexDirection: "column" as const,
    gap: 6,
  },
  fileItem: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "8px 10px",
    background: "#F4F4F0",
    borderRadius: 8,
  },
  fileName: {
    flex: 1,
    fontFamily: "'Inter', sans-serif",
    fontSize: 13,
    color: "#1B1C1A",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  fileSize: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 12,
    color: "#41484A",
    flexShrink: 0,
  },
  removeBtn: {
    border: "none",
    background: "transparent",
    color: "#41484A",
    cursor: "pointer",
    padding: "0 2px",
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
  },

  // ── Ingest button
  ingestBtn: {
    padding: "12px 24px",
    borderRadius: 9999,
    border: "none",
    background: "#002D37",
    color: "#FFFFFF",
    fontFamily: "'Inter', sans-serif",
    fontSize: 14,
    fontWeight: 600,
    cursor: "pointer",
    width: "100%",
    transition: "opacity 0.15s",
  },
  ingestBtnDisabled: {
    opacity: 0.4,
    cursor: "default",
  },

  // ── Results
  results: {
    display: "flex",
    flexDirection: "column" as const,
    gap: 8,
  },
  resultsTitle: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 13,
    color: "#41484A",
    fontWeight: 600,
  },
  resultItem: {
    padding: "8px 12px",
    borderRadius: 8,
    display: "flex",
    flexDirection: "column" as const,
    gap: 3,
  },
  resultOk: {
    background: "#E8F5E9",
    borderLeft: "3px solid #2E7D32",
  },
  resultError: {
    background: "#FFDAD6",
    borderLeft: "3px solid #93000A",
  },
  resultFile: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 13,
    color: "#1B1C1A",
    fontWeight: 500,
  },
  resultGood: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 12,
    color: "#1B5E20",
  },
  resultBad: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 12,
    color: "#93000A",
  },

  // ── KB list
  empty: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 14,
    color: "#41484A",
  },
  loading: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 13,
    color: "#41484A",
    fontWeight: 400,
    marginLeft: 8,
  },
  kbList: {
    display: "flex",
    flexDirection: "column" as const,
  },
  kbItem: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "12px 0",
    borderBottom: "1px solid #E8E2D2",
  },
  kbLeft: {
    flex: 1,
    display: "flex",
    flexDirection: "column" as const,
    gap: 2,
    minWidth: 0,
  },
  kbTitle: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 14,
    fontWeight: 500,
    color: "#1B1C1A",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  kbMeta: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 12,
    color: "#41484A",
  },
  deleteBtn: {
    border: "none",
    background: "transparent",
    color: "#41484A",
    cursor: "pointer",
    padding: "4px",
    flexShrink: 0,
    borderRadius: 4,
    display: "flex",
    alignItems: "center",
    transition: "color 0.15s",
  },
  deleteBtnHover: {
    color: "#93000A",
  },
};
