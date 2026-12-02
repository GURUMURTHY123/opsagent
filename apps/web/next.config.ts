// Next.js configuration for the OpsAgent web app.
// `output: "standalone"` makes `next build` emit a self-contained server bundle
// (.next/standalone) that the Dockerfile copies into a tiny runtime image.
// `outputFileTracingRoot` points at the monorepo root so the trace includes
// hoisted node_modules and Next does not guess the root from a stray lockfile.
import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: true,
  outputFileTracingRoot: path.join(__dirname, "../.."),
};

export default nextConfig;
