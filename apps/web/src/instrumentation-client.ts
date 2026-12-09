// Sentry and PostHog are disabled. Original client init kept below for re-enabling.

// import * as Sentry from "@sentry/nextjs";
// import posthog from "posthog-js";
//
// Sentry.init({
//   dsn: "https://073a01b6333a6447f765c54e0dc4b5c7@o4512004557504512.ingest.de.sentry.io/4512004565303376",
//   integrations: [Sentry.replayIntegration()],
//   tracesSampleRate: 1,
//   replaysSessionSampleRate: 0.1,
//   replaysOnErrorSampleRate: 1.0,
//   dataCollection: {},
// });
//
// posthog.init(process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN!, {
//   api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST,
//   defaults: "2026-08-30",
// });
//
// export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;

export {};
