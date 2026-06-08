import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Compile our workspace TypeScript packages from source.
  transpilePackages: ["@anc/shared", "@anc/db", "@anc/agents"],
  // pg and the Anthropic SDK are server-only Node libraries; keep them external to the bundle.
  serverExternalPackages: ["pg", "@anthropic-ai/sdk"],
};

export default nextConfig;
