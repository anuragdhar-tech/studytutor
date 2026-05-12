/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverComponentsExternalPackages: [
      "@langchain/community",
      "@langchain/langgraph",
      "@langchain/core",
      "@langchain/openai",
      "langchain",
    ],
  },
};

module.exports = nextConfig;
