import { OpenAIEmbeddings } from "@langchain/openai";

// text-embedding-3-small: 1536 dimensions, ~$0.00002 per 1k tokens
// Cheapest OpenAI embedding model — fine for semantic search at this scale
export const embeddings = new OpenAIEmbeddings({
  modelName: "text-embedding-3-small",
  openAIApiKey: process.env.OPENAI_API_KEY,
});
