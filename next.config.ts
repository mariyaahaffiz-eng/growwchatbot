import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  htmlLimitedBots: /.*/,
  serverExternalPackages: ["@huggingface/transformers", "chromadb"],
};

export default nextConfig;
