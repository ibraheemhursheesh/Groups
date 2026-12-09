// import { withSentryConfig } from "@sentry/nextjs"; // Sentry disabled
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "zljvldjqgainlmvgpngd.supabase.co",
        port: "",
        pathname: "/storage/v1/object/public/**",
      },
    ],
    dangerouslyAllowLocalIP: true,
  },
  allowedDevOrigins: ["192.168.43.167", "localhost"],
  cacheComponents: true,
};

export default nextConfig;

// Sentry disabled — re-enable by restoring the import above and wrapping nextConfig:
// export default withSentryConfig(nextConfig, {
//   org: "harchiche",
//   project: "javascript-nextjs",
//   silent: !process.env.CI,
//   widenClientFileUpload: true,
//   tunnelRoute: "/monitoring",
//   webpack: {
//     automaticVercelMonitors: true,
//     treeshake: {
//       removeDebugLogging: true,
//     },
//   },
// });
