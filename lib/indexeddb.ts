// IndexedDB persistence layer for chat history
// DB: agenticai_kb  |  Store: conversations  |  Key: id  |  Index: updatedAt

type Mode = "qa" | "revise" | "interview";

export interface ConversationMessage {
  role: "user" | "assistant";
  content: string;
  sources?: string[];
  loading?: boolean;
}

export interface Conversation {
  id: string;
  mode: Mode;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ConversationMessage[];
}

const DB_NAME    = "agenticai_kb";
const DB_VERSION = 1;
const STORE      = "conversations";
const MAX_CONVS  = 50;
const MAX_MSGS   = 20;

// Singleton promise so initDB() is safe to call multiple times
let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db    = req.result;
      const store = db.createObjectStore(STORE, { keyPath: "id" });
      store.createIndex("updatedAt", "updatedAt", { unique: false });
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror   = () => { dbPromise = null; reject(req.error); };
  });
  return dbPromise;
}

export async function initDB(): Promise<IDBDatabase> {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  return openDB();
}

export async function saveConversation(conv: Conversation): Promise<void> {
  if (typeof window === "undefined") return;

  const trimmed: Conversation = {
    ...conv,
    messages: conv.messages.length > MAX_MSGS
      ? conv.messages.slice(-MAX_MSGS)
      : conv.messages,
  };

  const db = await openDB();

  await new Promise<void>((resolve, reject) => {
    const tx    = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const req   = store.put(trimmed);
    req.onsuccess = () => resolve();
    req.onerror   = () => reject(req.error);
  });

  // Enforce 50-conversation cap: delete oldest by updatedAt if over limit
  await new Promise<void>((resolve, reject) => {
    const tx    = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const count = store.count();

    count.onsuccess = () => {
      if (count.result <= MAX_CONVS) { resolve(); return; }

      // Open a cursor on updatedAt index ascending → first record is oldest
      const idx    = store.index("updatedAt");
      const cursor = idx.openCursor(null, "next");

      cursor.onsuccess = () => {
        const c = cursor.result;
        if (!c) { resolve(); return; }
        const del = store.delete(c.primaryKey);
        del.onsuccess = () => resolve();
        del.onerror   = () => reject(del.error);
      };
      cursor.onerror = () => reject(cursor.error);
    };
    count.onerror = () => reject(count.error);
  });
}

export async function getConversations(): Promise<Conversation[]> {
  if (typeof window === "undefined") return [];

  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx    = db.transaction(STORE, "readonly");
    const store = tx.objectStore(STORE);
    const idx   = store.index("updatedAt");
    // Descending: newest first
    const cursor = idx.openCursor(null, "prev");
    const results: Conversation[] = [];

    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c) { resolve(results); return; }
      results.push(c.value as Conversation);
      c.continue();
    };
    cursor.onerror = () => reject(cursor.error);
  });
}

export async function deleteConversation(id: string): Promise<void> {
  if (typeof window === "undefined") return;

  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx    = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const req   = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror   = () => reject(req.error);
  });
}

export async function updateConversationTitle(id: string, title: string): Promise<void> {
  if (typeof window === "undefined") return;

  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx    = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const get   = store.get(id);

    get.onsuccess = () => {
      const conv = get.result as Conversation | undefined;
      if (!conv) { resolve(); return; }
      const put = store.put({ ...conv, title: title.trim() || conv.title });
      put.onsuccess = () => resolve();
      put.onerror   = () => reject(put.error);
    };
    get.onerror = () => reject(get.error);
  });
}
