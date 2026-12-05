# groupss

A pnpm monorepo with a Next.js front end and a long-running Hono API.

| Package           | What it is                                                                          |
| ----------------- | ----------------------------------------------------------------------------------- |
| `apps/web`        | Next.js app (port 3000). Renders pages; gets all data from the API.                 |
| `apps/api`        | Hono server on Node (port 4000). Auth (Better Auth), data, uploads, realtime (SSE). |
| `packages/db`     | Drizzle schema and client, used by the API and by the DB scripts.                   |
| `packages/shared` | Code both apps import: API response types, handle/poll/link helpers.                |

## Getting started

```bash
pnpm install
cp apps/api/.env.example apps/api/.env       # fill in DB, auth, Google, Supabase
cp apps/web/.env.example apps/web/.env.local
pnpm dev                                      # starts the API and the web app together
```

Then open http://localhost:3000.

Google sign-in goes through the API, so the Google Cloud console must list
`http://localhost:4000/api/auth/callback/google` (and the production equivalent)
as an authorized redirect URI.

## Commands (run from the repo root)

| Command          | Does                                     |
| ---------------- | ---------------------------------------- |
| `pnpm dev`       | API and web in watch mode, side by side  |
| `pnpm dev:api`   | API only                                 |
| `pnpm dev:web`   | Web only                                 |
| `pnpm build`     | Production builds of both apps           |
| `pnpm start`     | Runs both production builds              |
| `pnpm test`      | Every package's tests                    |
| `pnpm typecheck` | Type-checks every package                |
| `pnpm --filter @groupss/db studio` | Drizzle Studio on the database |

## How the pieces talk

- **Browser → API:** client components call `@/lib/api/browser`, which sends
  requests to `NEXT_PUBLIC_BACKEND_URL` with the session cookie.
- **Server components → API:** pages call `serverApi()` from `@/lib/api/server`,
  which forwards the incoming request's cookie.
- **Realtime:** the browser opens an `EventSource` to `/api/realtime` on the API.
  It is subscribed to the groups the user belongs to, and is updated when they
  join or leave one.
- **Auth:** Better Auth runs in the API at `/api/auth/*`. The web app uses the
  Better Auth client pointed at the API.

## Deploying

The session cookie has to reach both apps:

- Put web and API on sibling subdomains (for example `app.example.com` and
  `api.example.com`) and set `COOKIE_DOMAIN=.example.com` on the API.
- Set `WEB_ORIGIN` on the API to the web app's origin.
- Set `BETTER_AUTH_URL` on the API and `NEXT_PUBLIC_BACKEND_URL` on the web
  app to the API's public URL.

A web app on `*.vercel.app` with the API on a different domain will not share
the cookie.
