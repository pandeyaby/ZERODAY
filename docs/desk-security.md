# Desk web UI — security model and review

The Desk (`npm run play` → <http://127.0.0.1:3333/play>) runs the same scans as the
CLI, reads repositories and writes reports **on the machine it runs on**. It is a
local tool, not a multi-user service. This page states what it protects against
and records the 1.0 review.

## Defaults

| Protection | How |
|------------|-----|
| Listens on loopback | `npm run play` / `npm start` bind `127.0.0.1`. Only then is no token needed. |
| Token everywhere else | On any other address, and always in Docker, every request needs a token. Without `ZERODAY_UI_TOKEN` a random one is made for each run and printed as a link. Started without [`scripts/desk-server.mjs`](../scripts/desk-server.mjs) and without a token, the Desk refuses every request. |
| Answers only for loopback hosts | Middleware ([`src/middleware.ts`](../src/middleware.ts), [`src/lib/ui-guard.ts`](../src/lib/ui-guard.ts)) refuses any `Host` other than `localhost` / `127.0.0.1` / `::1` — this also defeats DNS rebinding. |
| No cross-site writes (CSRF) | `POST` to `/api/*` must be `Content-Type: application/json` (forces a CORS preflight the Desk never grants), and a cross-site `Origin` / `Sec-Fetch-Site` is refused. |
| Path sandbox | Every repo / output / report path must resolve (symlinks included) under the working directory or `ZERODAY_UI_ROOTS`. The sandbox root is server-side only: `cwd` and probe test seams are stripped from request bodies. |
| No framing | `X-Frame-Options: DENY`, `frame-ancestors 'none'`; `nosniff`; `Referrer-Policy: no-referrer`. |
| Secrets | Token *values* are never accepted from the browser (only an env-var name), never sent anywhere by the Desk, and responses / reports containing one are refused. |
| Spend | Live model calls need an explicit confirmation (`spendAcknowledged`). |

## Serving it to another machine

Only with a token:

```bash
ZERODAY_UI_TOKEN=$(openssl rand -hex 24) \
ZERODAY_UI_ALLOWED_HOSTS=desk.internal \
  npm start -- -H 0.0.0.0
# open http://desk.internal:3333/play?token=<token>  (moved into an HttpOnly cookie)
# API clients: Authorization: Bearer <token>
```

With `ZERODAY_UI_TOKEN` set, every request (loopback included) needs it. Leave it
out and a random token is printed at start. Put TLS in front of it (the cookie
is `Secure` on https).

**Docker:** `docker run -p 127.0.0.1:3000:3000 …` prints a link to open. The token
is needed even on your own machine: inside a container, a request from the
network looks the same as one from you, and its `Host` header can claim
anything. Pass `-e ZERODAY_UI_TOKEN=…` to choose the token. Anyone who can read
the container's logs can read a generated one.

## Accepted risk

- **Outbound probes.** *Live brain* and *Verify it yourself → live URL* send
  `GET /v1/models` (and, after confirmation, completions) to a URL you type. The
  server makes that request, so anyone who can use the Desk can make the host
  reach that URL. That is why the Desk is loopback-only by default.
- **Anyone with the token has the Desk.** It can scan any folder under the
  allowed roots and write reports there.

## 1.0 review (September 2026)

Checked every route in `src/app/api/` against a running server.

| # | Finding | Severity | Status |
|---|---------|----------|--------|
| 1 | `cwd` in the JSON body of `/api/desk`, `/api/live`, `/api/reports` became the path-sandbox root → scan any directory and write reports anywhere | High | Fixed — server-only fields dropped (`publicRequestBody`) |
| 2 | Cross-site `text/plain` POST accepted (CSRF) — e.g. a web page could change settings or start scans | High | Fixed — same-origin JSON only |
| 3 | Any `Host` accepted → DNS rebinding could read Desk responses; dev server listened on all interfaces | High | Fixed — loopback bind + Host allow-list |
| 4 | `/api/settings` stored arbitrary JSON fields | Low | Fixed — known fields, typed and bounded |
| 5 | No anti-framing headers | Low | Fixed |
| 6 | Server-side URL probe (SSRF by design) | Info | Accepted — loopback-only by default (see above) |

### Fixed after 1.1.1

| # | Finding | Severity | Status |
|---|---------|----------|--------|
| 7 | The Desk trusted `Host: localhost` without a token. With the Docker port published on a network interface (`-p 3000:3000`), any client that sent this header could read reports and start scans | High | Fixed — a token is required unless the server listens on loopback only |

Regression tests: [`tests/desk/ui-guard.test.ts`](../tests/desk/ui-guard.test.ts).
Report a vulnerability: [`SECURITY.md`](../SECURITY.md).
