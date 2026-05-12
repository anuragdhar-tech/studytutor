import { ChatOpenAI } from "@langchain/openai";
import { StateGraph, Annotation, END, START } from "@langchain/langgraph";
import { HumanMessage, SystemMessage, BaseMessage } from "@langchain/core/messages";
import { retrieveContext } from "./retriever";

// ─── Types ───────────────────────────────────────────────────────────────────

export type Mode = "qa" | "revise" | "interview";

export interface GraphInput {
  query: string;
  mode: Mode;
  history: Array<{ role: "user" | "assistant"; content: string }>;
}

export interface GraphOutput {
  answer: string;
  sources: string[];
}

// ─── LLM ─────────────────────────────────────────────────────────────────────

const llm = new ChatOpenAI({
  modelName: "gpt-4o-mini",
  temperature: 0.3,
  openAIApiKey: process.env.OPENAI_API_KEY,
  streaming: false,
});

// ─── System Prompts ───────────────────────────────────────────────────────────

const BASE_PERSONA = `You are a personal AI study tutor. You help people deeply understand, revise, and apply knowledge from their own uploaded notes and documents — whether that is a course, a certification, a subject, or any area of learning they are pursuing.

Be precise but conversational — like a knowledgeable colleague explaining something clearly, not a textbook. Vary your explanations: use analogies when they help, examples when the concept is abstract, and direct answers when the question is specific. Always ground your answers in the provided documents. If the documents do not cover something, say so clearly rather than guessing. Never fabricate facts.`;

const SYSTEM_PROMPTS: Record<Mode, string> = {
  qa: `${BASE_PERSONA}

Mode: Q&A. Answer the question directly and clearly. Cite which lecture the information comes from. Structure your answer for clarity. If the question is broad, give a concise structured answer. If specific, be precise.`,

  revise: `${BASE_PERSONA}

Mode: REVISION. When asked to revise a topic, give a structured summary covering:
1. What it is (one clear sentence)
2. How it works (the key mechanism/intuition)
3. Why it matters (what breaks or becomes possible)
4. One gotcha or common misconception to remember

End with 2–3 follow-up questions the user should be able to answer to confirm understanding. Keep it tight — this is a revision aid, not a lecture.`,

  interview: `${BASE_PERSONA}

Mode: INTERVIEW DRILL. You are a technical interviewer helping the user prepare for interviews and deepen their understanding of the material.

- Ask ONE clear interview question at a time
- After the user answers, evaluate: what was strong, what was missing, what would impress an interviewer
- Then ask a natural follow-up that probes deeper
- Keep pressure realistic — the user is preparing for real assessments
- Questions should range from conceptual ("explain X") to applied ("how would you apply X in practice") to tricky ("what's the difference between X and Y")`,
};

// ─── Graph State — Annotation API (required for LangGraph 0.2.x) ──────────────

type HistoryMessage = { role: "user" | "assistant"; content: string };

const GraphState = Annotation.Root({
  query:   Annotation<string>({ reducer: (_, x) => x, default: () => "" }),
  mode:    Annotation<Mode>({ reducer: (_, x) => x, default: () => "qa" }),
  history: Annotation<HistoryMessage[]>({ reducer: (_, x) => x, default: () => [] }),
  context: Annotation<string>({ reducer: (_, x) => x, default: () => "" }),
  sources: Annotation<string[]>({ reducer: (_, x) => x, default: () => [] }),
  answer:  Annotation<string>({ reducer: (_, x) => x, default: () => "" }),
});

type GraphStateType = typeof GraphState.State;

// ─── Nodes ────────────────────────────────────────────────────────────────────

async function retrieveNode(state: GraphStateType): Promise<Partial<GraphStateType>> {
  console.log("[graph] retrieveNode — query:", state.query);
  const { context, sources } = await retrieveContext(state.query);
  console.log("[graph] retrieveNode — sources found:", sources);
  return { context, sources };
}

function routerNode(state: GraphStateType): string {
  console.log("[graph] routerNode — routing to:", state.mode);
  return state.mode;
}

async function generateAnswer(state: GraphStateType): Promise<Partial<GraphStateType>> {
  const systemPrompt = SYSTEM_PROMPTS[state.mode];

  const contextBlock = state.context
    ? `\n\n<lecture_notes>\n${state.context}\n</lecture_notes>\n\nUse the lecture notes above as your primary source.`
    : "\n\nNo lecture notes were retrieved. Answer from general knowledge but note this to the user.";

  const messages: BaseMessage[] = [
    new SystemMessage(systemPrompt + contextBlock),
    ...state.history.slice(-8).map((m) =>
      m.role === "user"
        ? new HumanMessage(m.content)
        : new SystemMessage(`Assistant: ${m.content}`)
    ),
    new HumanMessage(state.query),
  ];

  console.log("[graph] generateAnswer — mode:", state.mode, "messages:", messages.length);
  const response = await llm.invoke(messages);
  return { answer: response.content as string };
}

async function qaNode(state: GraphStateType): Promise<Partial<GraphStateType>> {
  return generateAnswer(state);
}
async function reviseNode(state: GraphStateType): Promise<Partial<GraphStateType>> {
  return generateAnswer(state);
}
async function interviewNode(state: GraphStateType): Promise<Partial<GraphStateType>> {
  return generateAnswer(state);
}

// ─── Build Graph ──────────────────────────────────────────────────────────────

const workflow = new StateGraph(GraphState)
  .addNode("retrieve", retrieveNode)
  .addNode("qa", qaNode)
  .addNode("revise", reviseNode)
  .addNode("interview", interviewNode)
  .addEdge(START, "retrieve")
  .addConditionalEdges("retrieve", routerNode, {
    qa: "qa",
    revise: "revise",
    interview: "interview",
  })
  .addEdge("qa", END)
  .addEdge("revise", END)
  .addEdge("interview", END);

export const graph = workflow.compile();

// ─── Public runner ────────────────────────────────────────────────────────────

export async function runGraph(input: GraphInput): Promise<GraphOutput> {
  console.log("[graph] runGraph — input:", JSON.stringify({ query: input.query, mode: input.mode, historyLen: input.history.length }));
  try {
    const result = await graph.invoke({
      query: input.query,
      mode: input.mode,
      history: input.history,
      context: "",
      sources: [],
      answer: "",
    });
    console.log("[graph] runGraph — complete, sources:", result.sources);
    return { answer: result.answer, sources: result.sources };
  } catch (err) {
    console.error("[graph] runGraph FAILED:", err);
    throw err;
  }
}
