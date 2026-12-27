import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // Only for the container image: `next start` does not work with this output.
  output: process.env.BUILD_STANDALONE === "true" ? "standalone" : undefined,
};

export default nextConfig;
