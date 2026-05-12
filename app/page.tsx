"use client";

import { useState, useRef, useEffect, FormEvent, KeyboardEvent } from "react";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  initDB,
  saveConversation,
  getConversations,
  deleteConversation,
  updateConversationTitle,
  type Conversation,
} from "@/lib/indexeddb";

// ─── Types ────────────────────────────────────────────────────────────────────

type Mode = "qa" | "revise" | "interview";

interface Message {
  role: "user" | "assistant";
  content: string;
  sources?: string[];
  loading?: boolean;
}

const MODE_META: Record<Mode, { label: string; placeholder: string; hint: string; icon: string }> = {
  qa: {
    label: "Q&A",
    placeholder: "Ask anything from your lecture notes…",
    hint: "Ask a direct question. Answers are grounded in your loaded lecture notes.",
    icon: "quiz",
  },
  revise: {
    label: "Revise",
    placeholder: "e.g. Revise TF-IDF, or Help me revise Word2Vec…",
    hint: "Get a structured revision summary with follow-up questions.",
    icon: "auto_stories",
  },
  interview: {
    label: "Interview Drill",
    placeholder: "e.g. Interview me on embeddings, or Ask me about NLP pipelines…",
    hint: "AI acts as your interviewer — asks, evaluates, follows up.",
    icon: "record_voice_over",
  },
};

const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "StudyTutor";

const HARDCODED_SUGGESTIONS: Record<Mode, string[]> = {
  qa: [
    "What is TF-IDF and how does it differ from BoW?",
    "Explain Word2Vec skip-gram vs CBOW",
    "What is the intuition behind cosine similarity?",
    "How does RAG work end to end?",
  ],
  revise: [
    "Give me a revision summary of key concepts",
    "Revise the main ideas — hit the key points I need to remember",
    "What are the three things I must remember from this topic?",
    "Summarise the core material as if I have 5 minutes before an exam",
  ],
  interview: [
    "Interview me on a topic from my notes",
    "Ask me a senior-level question from my documents",
    "Drill me on a key concept — start with a hard question",
    "Give me a tricky interview question and evaluate my answer",
  ],
};

const SUGGESTION_TEMPLATES: Record<Mode, string[]> = {
  qa: [
    "What is {topic} and why does it matter?",
    "Explain {topic} like I'm hearing it for the first time",
    "What are the most important things to know about {topic}?",
    "How does {topic} work under the hood?",
    "What problems does {topic} solve?",
    "What is the difference between {topic} and similar concepts?",
  ],
  revise: [
    "Give me a revision summary of {topic}",
    "Revise {topic} — hit the key points I need to remember",
    "What are the three things I must remember about {topic}?",
    "Test my understanding of {topic} with follow-up questions",
    "Summarise {topic} as if I have 5 minutes before an exam",
  ],
  interview: [
    "Interview me on {topic}",
    "Ask me a senior-level question about {topic}",
    "What would an interviewer ask about {topic}?",
    "Drill me on {topic} — start with a hard question",
    "Give me a tricky interview question about {topic} and evaluate my answer",
  ],
};

const MODE_BADGE: Record<Mode, string> = { qa: "Q&A", revise: "Revise", interview: "Interview" };

// Colored dots for conversation history items
const MODE_DOT_COLOR: Record<Mode, string> = {
  qa:        "#1A434E",
  revise:    "#FDC66B",
  interview: "#E07B6A",
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function relativeTime(ts: number): string {
  const diff = Date.now() - ts;
  const min  = 60_000;
  const hr   = 3_600_000;
  const day  = 86_400_000;

  if (diff < min)       return "just now";
  if (diff < hr)        return `${Math.floor(diff / min)}m ago`;
  if (diff < day)       return `${Math.floor(diff / hr)}h ago`;
  if (diff < 2 * day)   return "yesterday";
  return `${Math.floor(diff / day)}d ago`;
}

function shuffleArray<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function cleanTitle(raw: string): string | null {
  let s = raw.trim();
  s = s.replace(/^day\s*\d+\s*[-—_]?\s*/i, "");
  s = s.replace(/^session[_\s]*\d{2}\w{3}\d{2,4}[_\s]*/i, "");
  s = s.replace(/^\d+\s*[-—_]\s*/, "");
  s = s.replace(/\s*([-—_]\s*)?(lecture|notes?|session|class|recording)s?$/i, "");
  s = s.replace(/^[-_\s]+|[-_\s]+$/g, "");
  s = s.replace(/[_-]+/g, " ").trim();
  s = s.replace(/\b\w/g, c => c.toUpperCase());
  s = s.trim();
  const result = s.length >= 3 ? s : null;
  console.log(`cleanTitle: "${raw}" → "${result}"`);
  return result;
}

function buildSuggestionsForMode(titles: string[], m: Mode): string[] {
  const cleaned = titles.map(cleanTitle).filter((t): t is string => t !== null);
  const picks   = shuffleArray(cleaned).slice(0, 4);
  const templates = SUGGESTION_TEMPLATES[m];

  const result = picks.map((topic) => {
    const tpl = templates[Math.floor(Math.random() * templates.length)];
    return tpl.replace("{topic}", topic);
  });

  let i = 0;
  while (result.length < 4) {
    result.push(HARDCODED_SUGGESTIONS[m][i % HARDCODED_SUGGESTIONS[m].length]);
    i++;
  }
  return result;
}

function buildSuggestions(titles: string[]): Record<Mode, string[]> {
  return {
    qa:        buildSuggestionsForMode(titles, "qa"),
    revise:    buildSuggestionsForMode(titles, "revise"),
    interview: buildSuggestionsForMode(titles, "interview"),
  };
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function ChatPage() {
  const [messages, setMessages]         = useState<Message[]>([]);
  const [input, setInput]               = useState("");
  const [mode, setMode]                 = useState<Mode>("qa");
  const [loading, setLoading]           = useState(false);
  const [convId, setConvId]               = useState<string>(() => crypto.randomUUID());
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [hoveredConvId, setHoveredConvId] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId]       = useState<string | null>(null);
  const [renamingId, setRenamingId]       = useState<string | null>(null);
  const [renameValue, setRenameValue]     = useState("");
  const [suggestions, setSuggestions]         = useState<Record<Mode, string[]>>(HARDCODED_SUGGESTIONS);
  const [hoveredSuggestion, setHoveredSuggestion] = useState<string | null>(null);
  const [activeConversationTitle, setActiveConversationTitle] = useState<string | null>(null);

  const bottomRef        = useRef<HTMLDivElement>(null);
  const textareaRef      = useRef<HTMLTextAreaElement>(null);
  const lectureTitlesRef = useRef<string[]>([]);
  // Track createdAt so restoring a conversation preserves the original timestamp
  const convCreatedAtRef = useRef<number>(Date.now());

  // Init IndexedDB and load history on mount; fetch dynamic suggestions
  useEffect(() => {
    initDB().catch(() => {});
    getConversations().then(setConversations).catch(() => {});

    fetch("/api/ingest")
      .then((r) => r.json())
      .then((data) => {
        const titles: string[] = (data.lectures ?? [])
          .map((l: { lecture_title: string }) => l.lecture_title)
          .filter(Boolean);
        if (titles.length === 0) return;
        lectureTitlesRef.current = titles;
        setSuggestions(buildSuggestions(titles));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Auto-resize textarea
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "44px";
    ta.style.height = Math.min(ta.scrollHeight, 160) + "px";
  }, [input]);

  // Close the 3-dot dropdown when clicking outside it
  useEffect(() => {
    if (!openMenuId) return;
    const handler = () => setOpenMenuId(null);
    document.addEventListener("click", handler);
    return () => document.removeEventListener("click", handler);
  }, [openMenuId]);

  const refreshHistory = () =>
    getConversations().then(setConversations).catch(() => {});

  const sendMessage = async (text: string) => {
    if (!text.trim() || loading) return;

    const userMsg: Message       = { role: "user", content: text.trim() };
    const placeholderMsg: Message = { role: "assistant", content: "", loading: true };

    setMessages((prev) => [...prev, userMsg, placeholderMsg]);
    setInput("");
    setLoading(true);

    const history = [...messages, userMsg]
      .filter((m) => !m.loading)
      .map((m) => ({ role: m.role, content: m.content }));

    try {
      const res  = await fetch("/api/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: text.trim(), mode, history }),
      });

      const data = await res.json();

      if (!res.ok) throw new Error(data.error || "Unknown error");

      const assistantMsg: Message = {
        role: "assistant",
        content: data.answer,
        sources: data.sources ?? [],
      };

      setMessages((prev) => {
        const next = [...prev.slice(0, -1), assistantMsg];

        // Auto-save after assistant response completes
        const firstUser = next.find((m) => m.role === "user");
        const title     = firstUser
          ? firstUser.content.slice(0, 60)
          : "Conversation";

        const conv: Conversation = {
          id:        convId,
          mode,
          title,
          createdAt: convCreatedAtRef.current,
          updatedAt: Date.now(),
          messages:  next.filter((m) => !m.loading) as Conversation["messages"],
        };

        saveConversation(conv).then(refreshHistory).catch(() => {});

        // Update top bar title on first save
        setActiveConversationTitle(title.slice(0, 50) + (title.length > 50 ? "…" : ""));

        return next;
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Something went wrong";
      setMessages((prev) => [
        ...prev.slice(0, -1),
        { role: "assistant", content: `⚠️ Error: ${message}`, sources: [] },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input);
    }
  };

  const startNewChat = () => {
    const newId = crypto.randomUUID();
    setConvId(newId);
    convCreatedAtRef.current = Date.now();
    setMessages([]);
    setActiveConversationTitle(null);
  };

  const switchMode = (m: Mode) => {
    setMode(m);
    startNewChat();
    // Reshuffle suggestions on mode switch
    if (lectureTitlesRef.current.length > 0) {
      setSuggestions(buildSuggestions(lectureTitlesRef.current));
    }
  };

  const loadConversation = (conv: Conversation) => {
    setMessages(conv.messages as Message[]);
    setMode(conv.mode);
    setConvId(conv.id);
    convCreatedAtRef.current = conv.createdAt;
    setActiveConversationTitle(conv.title.slice(0, 50) + (conv.title.length > 50 ? "…" : ""));
  };

  const handleDeleteConversation = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setOpenMenuId(null);
    await deleteConversation(id).catch(() => {});
    if (id === convId) startNewChat();
    refreshHistory();
  };

  const startRename = (e: React.MouseEvent, conv: Conversation) => {
    e.stopPropagation();
    setOpenMenuId(null);
    setRenamingId(conv.id);
    setRenameValue(conv.title);
  };

  const commitRename = async (id: string) => {
    await updateConversationTitle(id, renameValue).catch(() => {});
    setRenamingId(null);
    setRenameValue("");
    refreshHistory();
  };

  return (
    <div style={styles.shell}>
      {/* ── Sidebar ── */}
      <aside style={styles.sidebar}>
        <div style={styles.sidebarTop}>
          {/* Logo */}
          <div style={styles.logoSection}>
            <div style={styles.logoAvatar}>S</div>
            <div>
              <div style={styles.logoText}>{APP_NAME}</div>
              <div style={styles.logoTagline}>Intellectual Sanctuary</div>
            </div>
          </div>

          {/* New Chat */}
          <button style={styles.newChatBtn} onClick={startNewChat}>
            <span className="material-symbols-outlined" style={{ fontSize: 16 }}>chat</span>
            New Chat
          </button>

          {/* Mode nav */}
          <nav style={styles.nav}>
            {(Object.keys(MODE_META) as Mode[]).map((m) => (
              <button
                key={m}
                style={{ ...styles.navBtn, ...(mode === m ? styles.navBtnActive : {}) }}
                onClick={() => switchMode(m)}
              >
                <span
                  className="material-symbols-outlined"
                  style={{
                    fontSize: 18,
                    fontVariationSettings: mode === m ? "'FILL' 1" : "'FILL' 0",
                  }}
                >
                  {MODE_META[m].icon}
                </span>
                {MODE_META[m].label}
              </button>
            ))}
          </nav>

          {/* Recent chats */}
          <div style={styles.historySection}>
            <div style={styles.historySectionHeader}>
              <span style={styles.historySectionTitle}>Recent</span>
              <button style={styles.newChatSmallBtn} onClick={startNewChat}>
                + New
              </button>
            </div>

            <div style={styles.historyList}>
              {conversations.length === 0 ? (
                <div style={styles.historyEmpty}>No recent chats</div>
              ) : (
                conversations.map((conv) => {
                  const isActive   = conv.id === convId;
                  const isHovered  = hoveredConvId === conv.id;
                  const menuOpen   = openMenuId === conv.id;
                  const isRenaming = renamingId === conv.id;
                  return (
                    <div
                      key={conv.id}
                      style={{
                        ...styles.historyItem,
                        ...(isActive  ? styles.historyItemActive  : {}),
                        ...(isHovered && !isActive ? styles.historyItemHover : {}),
                      }}
                      onClick={() => { if (!isRenaming) loadConversation(conv); }}
                      onMouseEnter={() => setHoveredConvId(conv.id)}
                      onMouseLeave={() => setHoveredConvId(null)}
                    >
                      {isRenaming ? (
                        <input
                          style={styles.renameInput}
                          value={renameValue}
                          autoFocus
                          onChange={(e) => setRenameValue(e.target.value)}
                          onBlur={() => commitRename(conv.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") { e.preventDefault(); commitRename(conv.id); }
                            if (e.key === "Escape") { setRenamingId(null); setRenameValue(""); }
                          }}
                          onClick={(e) => e.stopPropagation()}
                        />
                      ) : (
                        <div style={styles.historyTitleRow}>
                          <span
                            style={{
                              ...styles.modeDot,
                              background: MODE_DOT_COLOR[conv.mode],
                            }}
                          />
                          <span style={styles.historyTitle}>{conv.title}</span>
                        </div>
                      )}
                      <div style={styles.historyMeta}>
                        <span style={styles.historyTime}>{relativeTime(conv.updatedAt)}</span>
                      </div>

                      {/* 3-dot menu button — visible on hover */}
                      {(isHovered || menuOpen) && !isRenaming && (
                        <button
                          style={styles.historyMenuBtn}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId(menuOpen ? null : conv.id);
                          }}
                          aria-label="Conversation options"
                        >
                          <span className="material-symbols-outlined" style={{ fontSize: 16 }}>more_horiz</span>
                        </button>
                      )}

                      {/* Inline dropdown */}
                      {menuOpen && (
                        <div
                          style={styles.historyDropdown}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            style={styles.historyDropdownItem}
                            onClick={(e) => startRename(e, conv)}
                          >
                            Rename
                          </button>
                          <button
                            style={{ ...styles.historyDropdownItem, ...styles.historyDropdownItemDanger }}
                            onClick={(e) => handleDeleteConversation(e, conv.id)}
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Sidebar footer */}
        <div style={styles.sidebarBottom}>
          <Link href="/ingest" style={styles.ingestLink}>
            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>add_circle</span>
            Add Document
          </Link>
        </div>
      </aside>

      {/* ── Main ── */}
      <main style={styles.main}>
        {/* Top bar */}
        <div style={styles.topBar}>
          <span style={styles.topBarTitle}>
            {activeConversationTitle ?? MODE_META[mode].label}
          </span>
        </div>

        <div style={styles.chatScroll}>
          {messages.length === 0 ? (
            <EmptyState
              mode={mode}
              suggestions={suggestions[mode]}
              onSuggestion={sendMessage}
              hoveredSuggestion={hoveredSuggestion}
              setHoveredSuggestion={setHoveredSuggestion}
            />
          ) : (
            <div style={styles.messages}>
              {messages.map((msg, i) => (
                <MessageBubble key={i} msg={msg} mode={mode} />
              ))}
              <div ref={bottomRef} />
            </div>
          )}
        </div>

        {/* ── Input bar ── */}
        <div style={styles.inputBarWrap}>
          <form style={styles.inputBar} onSubmit={handleSubmit}>
            <textarea
              ref={textareaRef}
              style={styles.textarea}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={MODE_META[mode].placeholder}
              disabled={loading}
              rows={1}
            />
            <button
              type="submit"
              style={{ ...styles.sendBtn, ...(loading || !input.trim() ? styles.sendBtnDisabled : {}) }}
              disabled={loading || !input.trim()}
              aria-label="Send"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 20, color: "#FFFFFF" }}>
                arrow_upward
              </span>
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function EmptyState({
  mode,
  suggestions,
  onSuggestion,
  hoveredSuggestion,
  setHoveredSuggestion,
}: {
  mode: Mode;
  suggestions: string[];
  onSuggestion: (s: string) => void;
  hoveredSuggestion: string | null;
  setHoveredSuggestion: (s: string | null) => void;
}) {
  return (
    <div style={styles.emptyState}>
      <div style={styles.emptyIcon}>✦</div>
      <h2 style={styles.emptyTitle}>Your personal study tutor</h2>
      <p style={styles.emptyText}>
        Ask questions, revise concepts, or drill for interviews —<br />
        all grounded in your lecture notes.
      </p>
      <div style={styles.suggestionsGrid}>
        {suggestions.map((s) => (
          <button
            key={s}
            style={{
              ...styles.suggestionBtn,
              ...(hoveredSuggestion === s ? styles.suggestionBtnHover : {}),
            }}
            onClick={() => onSuggestion(s)}
            onMouseEnter={() => setHoveredSuggestion(s)}
            onMouseLeave={() => setHoveredSuggestion(null)}
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

function MessageBubble({ msg, mode }: { msg: Message; mode: Mode }) {
  const isUser = msg.role === "user";

  if (msg.loading) {
    return (
      <div style={styles.assistantRow}>
        <div style={styles.assistantBubble}>
          <div style={styles.assistantLabel}>
            <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#7F5700" }}>
              {MODE_META[mode].icon}
            </span>
            {MODE_META[mode].label.toUpperCase()}
          </div>
          <ThinkingDots />
        </div>
      </div>
    );
  }

  return (
    <div style={isUser ? styles.userRow : styles.assistantRow}>
      <div style={isUser ? styles.userBubble : styles.assistantBubble}>
        {isUser ? (
          <span style={{ whiteSpace: "pre-wrap" }}>{msg.content}</span>
        ) : (
          <>
            <div style={styles.assistantLabel}>
              <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#7F5700" }}>
                {MODE_META[mode].icon}
              </span>
              {MODE_META[mode].label.toUpperCase()}
            </div>
            <div className="prose">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
            </div>
          </>
        )}
      </div>
      {!isUser && msg.sources && msg.sources.length > 0 && (
        <div style={styles.sourcesRow}>
          {msg.sources.map((s) => (
            <span key={s} style={styles.sourceChip}>
              <span className="material-symbols-outlined" style={{ fontSize: 13 }}>description</span>
              {s}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function ThinkingDots() {
  return (
    <span style={{ display: "flex", gap: 5, alignItems: "center", padding: "4px 0" }}>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          style={{
            width: 6, height: 6, borderRadius: "50%",
            background: "#7F5700",
            animation: "studyPulse 1.2s infinite",
            animationDelay: `${i * 0.2}s`,
            display: "inline-block",
          }}
        />
      ))}
      <span style={{ fontSize: 12, color: "#41484A", marginLeft: 6, fontFamily: "'Inter', sans-serif" }}>
        Searching notes…
      </span>
      <style>{`@keyframes studyPulse { 0%,60%,100%{opacity:.3} 30%{opacity:1} }`}</style>
    </span>
  );
}

// ─── Inline Styles ────────────────────────────────────────────────────────────

const styles: Record<string, React.CSSProperties> = {
  // ── Shell layout
  shell: {
    display: "flex",
    height: "100vh",
    overflow: "hidden",
    background: "#FAF9F5",
    fontFamily: "'Inter', sans-serif",
  },

  // ── Sidebar
  sidebar: {
    width: 260,
    minWidth: 260,
    borderRight: "1px solid #C1C8CA",
    display: "flex",
    flexDirection: "column",
    background: "#F4F4F0",
    padding: "24px 12px 16px",
  },
  sidebarTop: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    minHeight: 0,
  },
  sidebarBottom: {
    paddingTop: 12,
    borderTop: "1px solid #C1C8CA",
  },

  // ── Logo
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

  // ── New Chat button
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
  },

  // ── Nav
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
    textAlign: "left",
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
    transition: "background 0.15s",
  },
  navBtnActive: {
    background: "#1A434E",
    color: "#88AFBC",
  },

  // ── History
  historySection: {
    marginTop: 12,
    display: "flex",
    flexDirection: "column",
    flex: 1,
    minHeight: 0,
  },
  historySectionHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
    paddingLeft: 4,
    paddingRight: 4,
  },
  historySectionTitle: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 11,
    fontWeight: 600,
    color: "#41484A",
    textTransform: "uppercase" as const,
    letterSpacing: "0.08em",
  },
  newChatSmallBtn: {
    fontSize: 11,
    padding: "2px 8px",
    borderRadius: 6,
    border: "1px solid #C1C8CA",
    background: "transparent",
    color: "#41484A",
    cursor: "pointer",
    fontFamily: "'Inter', sans-serif",
  },
  historyList: {
    overflowY: "auto" as const,
    flex: 1,
    display: "flex",
    flexDirection: "column",
    gap: 2,
  },
  historyItem: {
    position: "relative" as const,
    padding: "8px 10px",
    borderRadius: 8,
    cursor: "pointer",
    background: "transparent",
    textAlign: "left" as const,
    width: "100%",
    border: "none",
  },
  historyItemActive: {
    background: "#E9E8E4",
    borderLeft: "2px solid #002D37",
    paddingLeft: 8,
  },
  historyItemHover: {
    background: "#EFEEEA",
  },
  historyTitleRow: {
    display: "flex",
    alignItems: "center",
    gap: 0,
    paddingRight: 20,
  },
  modeDot: {
    width: 6,
    height: 6,
    borderRadius: "50%",
    display: "inline-block",
    flexShrink: 0,
    marginRight: 7,
  },
  historyTitle: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 13,
    color: "#1B1C1A",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
    display: "block",
    flex: 1,
  },
  historyMeta: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
    paddingLeft: 13,
  },
  historyTime: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 11,
    color: "#41484A",
  },
  historyEmpty: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 12,
    color: "#71787B",
    padding: "12px 10px",
    textAlign: "center" as const,
  },
  historyMenuBtn: {
    position: "absolute" as const,
    right: 4,
    top: "50%",
    transform: "translateY(-50%)",
    background: "none",
    border: "none",
    color: "#41484A",
    cursor: "pointer",
    padding: "2px 4px",
    borderRadius: 4,
    lineHeight: 1,
    display: "flex",
    alignItems: "center",
  },
  historyDropdown: {
    position: "absolute" as const,
    right: 0,
    top: "calc(100% + 2px)",
    zIndex: 10,
    background: "#FFFFFF",
    border: "1px solid #C1C8CA",
    borderRadius: 8,
    overflow: "hidden",
    minWidth: 110,
    boxShadow: "0 4px 16px rgba(26,67,78,0.12)",
  },
  historyDropdownItem: {
    display: "block",
    width: "100%",
    padding: "8px 12px",
    background: "none",
    border: "none",
    color: "#1B1C1A",
    fontFamily: "'Inter', sans-serif",
    fontSize: 13,
    textAlign: "left" as const,
    cursor: "pointer",
  },
  historyDropdownItemDanger: {
    color: "#93000A",
  },
  renameInput: {
    width: "100%",
    background: "#FFFFFF",
    border: "1px solid #002D37",
    borderRadius: 4,
    color: "#1B1C1A",
    fontFamily: "'Inter', sans-serif",
    fontSize: 13,
    padding: "2px 6px",
    outline: "none",
  },

  // ── Ingest link (sidebar footer)
  ingestLink: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 16px",
    borderRadius: 9999,
    border: "none",
    color: "#41484A",
    fontFamily: "'Inter', sans-serif",
    fontSize: 14,
    fontWeight: 600,
    textDecoration: "none",
    cursor: "pointer",
    letterSpacing: "0.01em",
    background: "transparent",
  },

  // ── Main area
  main: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },

  // ── Top bar
  topBar: {
    height: 48,
    display: "flex",
    alignItems: "center",
    paddingLeft: 24,
    paddingRight: 24,
    background: "rgba(250, 249, 245, 0.85)",
    backdropFilter: "blur(8px)",
    WebkitBackdropFilter: "blur(8px)",
    borderBottom: "1px solid #C1C8CA",
    position: "sticky" as const,
    top: 0,
    zIndex: 10,
    flexShrink: 0,
  },
  topBarTitle: {
    fontFamily: "'Playfair Display', serif",
    fontSize: 18,
    fontWeight: 600,
    color: "#002D37",
  },

  // ── Chat scroll + messages
  chatScroll: {
    flex: 1,
    overflowY: "auto" as const,
    padding: "24px 0",
  },
  messages: {
    maxWidth: 720,
    margin: "0 auto",
    padding: "0 24px",
    display: "flex",
    flexDirection: "column",
    gap: 24,
  },

  // ── Empty state
  emptyState: {
    maxWidth: 560,
    margin: "80px auto 0",
    padding: "0 24px",
    textAlign: "center" as const,
  },
  emptyIcon: {
    fontFamily: "'Playfair Display', serif",
    fontSize: 48,
    color: "#002D37",
    marginBottom: 16,
    lineHeight: 1,
  },
  emptyTitle: {
    fontFamily: "'Playfair Display', serif",
    fontSize: 28,
    fontWeight: 700,
    color: "#002D37",
    marginBottom: 12,
  },
  emptyText: {
    fontFamily: "'Inter', sans-serif",
    fontSize: 16,
    color: "#41484A",
    lineHeight: 1.7,
    marginBottom: 32,
  },
  suggestionsGrid: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: 10,
  },
  suggestionBtn: {
    padding: "14px 16px",
    borderRadius: 8,
    border: "1px solid #E8E2D2",
    borderLeft: "3px solid #FDC66B",
    background: "#FFFFFF",
    color: "#1B1C1A",
    fontFamily: "'Inter', sans-serif",
    fontSize: 14,
    cursor: "pointer",
    textAlign: "left" as const,
    lineHeight: 1.5,
    boxShadow: "0 2px 8px rgba(26,67,78,0.06)",
    transition: "box-shadow 0.15s, border-left-color 0.15s",
  },
  suggestionBtnHover: {
    boxShadow: "0 4px 16px rgba(26,67,78,0.10)",
    borderLeft: "3px solid #002D37",
  },

  // ── Message rows
  userRow: {
    display: "flex",
    justifyContent: "flex-end",
  },
  assistantRow: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 8,
  },

  // ── Message bubbles
  userBubble: {
    maxWidth: "75%",
    background: "#E3E2DF",
    borderRadius: "8px 8px 2px 8px",
    padding: "12px 16px",
    fontFamily: "'Inter', sans-serif",
    fontSize: 16,
    color: "#1B1C1A",
    lineHeight: 1.6,
  },
  assistantBubble: {
    width: "100%",
    background: "#F7F3EB",
    border: "1px solid #E8E2D2",
    borderLeft: "4px solid #FDC66B",
    borderRadius: "2px 8px 8px 8px",
    padding: "20px 24px",
    boxShadow: "0 4px 24px rgba(26,67,78,0.04)",
  },
  assistantLabel: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    fontFamily: "'Inter', sans-serif",
    fontSize: 11,
    fontWeight: 600,
    color: "#002D37",
    textTransform: "uppercase" as const,
    letterSpacing: "0.08em",
    marginBottom: 12,
  },

  // ── Source chips
  sourcesRow: {
    display: "flex",
    gap: 6,
    flexWrap: "wrap" as const,
  },
  sourceChip: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    padding: "4px 10px",
    borderRadius: 9999,
    background: "rgba(253,198,107,0.15)",
    border: "1px solid rgba(127,87,0,0.2)",
    color: "#765100",
    fontFamily: "'Inter', sans-serif",
    fontSize: 13,
    fontWeight: 500,
  },

  // ── Input bar
  inputBarWrap: {
    background: "rgba(250,249,245,0.95)",
    backdropFilter: "blur(8px)",
    WebkitBackdropFilter: "blur(8px)",
    borderTop: "1px solid #C1C8CA",
    flexShrink: 0,
  },
  inputBar: {
    maxWidth: 720,
    margin: "0 auto",
    padding: "12px 24px 20px",
    display: "flex",
    gap: 10,
    alignItems: "flex-end",
  },
  textarea: {
    flex: 1,
    resize: "none" as const,
    background: "#FFFFFF",
    border: "1px solid #C1C8CA",
    borderRadius: 12,
    color: "#1B1C1A",
    fontFamily: "'Inter', sans-serif",
    fontSize: 15,
    padding: "12px 16px",
    outline: "none",
    lineHeight: 1.5,
    maxHeight: 160,
    overflowY: "auto" as const,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    border: "none",
    background: "#002D37",
    color: "#FFFFFF",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    transition: "opacity 0.15s",
  },
  sendBtnDisabled: {
    opacity: 0.35,
    cursor: "default",
  },
};
