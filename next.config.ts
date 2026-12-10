import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  outputFileTracingIncludes: {
    "/api/admin/ai-assistant/draft": ["./docs/FTH_AI_KNOWLEDGE_BASE.md"],
  },
};

export default nextConfig;
