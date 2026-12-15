import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  // This folder sits inside a larger one that has its own lock file: build from here.
  turbopack: { root: process.cwd() },
  async headers() {
    return [{ source: "/(.*)", headers: [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "no-referrer" },
      // Search engines must never list the owner's dashboard.
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
    ] }];
  },
};
export default config;
