import type { NextConfig } from "next";

const securityHeaders = [
  // Prevent clickjacking — disallows all iframe embedding
  { key: "X-Frame-Options",        value: "DENY" },
  // Stop browser from guessing MIME types — prevents drive-by downloads
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Restrict referrer info sent to third parties
  { key: "Referrer-Policy",        value: "strict-origin-when-cross-origin" },
  // Legacy XSS filter for old browsers (belt + suspenders)
  { key: "X-XSS-Protection",       value: "1; mode=block" },
  // Only allow microphone on interview pages (for voice recording)
  { key: "Permissions-Policy",     value: "camera=(), microphone=(self), geolocation=()" },
  // DNS prefetch control
  { key: "X-DNS-Prefetch-Control", value: "on" },
];

const nextConfig: NextConfig = {
  // Standalone output: bundles everything needed into .next/standalone
  // so the Docker image only needs `node server.js` — no node_modules at runtime.
  output: "standalone",

  // Allow the preview tool and LAN devices to access the dev server without CORS warnings
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  turbopack: {
    // Resolve workspace root detection warning when multiple lockfiles exist
    root: __dirname,
  },

  async headers() {
    return [
      {
        // Apply security headers to every route
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        // Aggressive no-cache for SSE streaming routes (already set in vercel.json,
        // but also set here for Docker/local deployments)
        source: "/api/interview/message",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Pragma",        value: "no-cache" },
        ],
      },
    ];
  },
};

export default nextConfig;
