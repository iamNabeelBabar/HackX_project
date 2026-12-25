# ShadowByte AI API

Knowledge ingestion requires a separate worker. Run `uv run python -m app.services.vectors` once to provision or validate the shared index, then `uv run python -m app.worker` alongside the API. Both processes need the same private storage directory. See the [Part 1 handoff](../docs/PART_1_HANDOFF.md) for settings, verification and retention behavior.

The same worker also processes AI FAQ generation and review. See the [Part 2 handoff](../docs/PART_2_HANDOFF.md) for approval gates, model pricing, usage reconciliation and verification results. The existing managed index is already provisioned.

From backend/ with Python 3.13 and uv installed, run `uv sync`. Copy .env.example to .env only for a new environment. Set a long random SESSION_SECRET, a PostgreSQL DATABASE_URL, the Google web client credentials, a Resend key and verified EMAIL_FROM, and one SUPER_ADMIN_EMAIL. Never commit .env. Only the verified account matching that email receives administrator access. No accounts are seeded.

Run `uv run alembic upgrade head` before starting the server. The initial migration creates the shadowbyte schema and application tables. The database role must be able to create the schema. Use a migration role for deployment and restrict runtime grants to the app schema. For later revisions inspect generated migrations before applying them. Check the schema with `uv run alembic check`.

Run `uv run main.py` from backend/. The local server uses the port in `API_URL` and stays running until you press Ctrl+C. Swagger is at http://localhost:8000/docs. Keep the browser on localhost. Set API_URL and the frontend NEXT_PUBLIC_API_URL to the same backend origin. To use port 8001 change both values and restart both apps. Google needs exact callback URLs at /auth/google/callback on each backend origin. While the OAuth app is in testing, add each Google account to the test user list.

## Super Admin

`GET /api/v1/dashboard?workspace=platform` requires Super Admin access. It adds cumulative user totals for 14 days and production session counts for seven days, oldest first through `today` in UTC. Monthly additions count registrations, currently individual accounts created this month, approvals, new assistants, production conversations and new undeleted sources.

`POST /api/v1/admin/policies` creates a platform restriction. Omit both scope IDs for global coverage. The structured classifier receives active rules with each question. A matching platform `BLOCK` ends the turn before retrieval or generation. Use `PATCH /api/v1/policies/{id}` to update or disable an instruction.

## Query agent

Set `CHAT_MODEL` for routine chat and `CHAT_COMPLEX_MODEL` for multi-step answers and draft corrections. Empty values inherit the FAQ model and routine chat model respectively. Luna uses no reasoning effort and Sol uses low effort. Restart the API after changing settings. Configure both model IDs in `AI_MODEL_PRICES` for cost reporting.

See the [workflow diagram and operator guide](../docs/queryagentwored.docx). The chat graph classifies, chooses a standalone query, retrieves authorized passages, evaluates evidence and validates a maximum of two drafts. An optional alternative search runs at most once, subject to policy, request budget and `CHAT_REFINE_WINDOW_SECONDS` (default 8, zero disables). This window controls starting a retry, not total response time.

With memory enabled, a clarification resumes on the next message in the same conversation. Published reviews appear in Unanswered Questions. Reviewers can save, improve, ask for clarification, reply privately, publish or decline. The paginated `/unanswered?inbox=true` endpoint counts matching production questions per tab. Each conversation keeps its own review. Owners can PATCH a published `/unanswered/{key}` with question and answer, or DELETE it with the current `status` query parameter. Deleting withdraws linked knowledge and preserves conversation messages. The worker uses the existing resolution timestamp to distinguish a revision from a first delivery. Restart both API and worker when upgrading. Once indexed, a shared answer matches the standalone or edited question alongside semantic results, subject to the same retrieval and policy checks. User and reviewer waits store a JSON LangGraph checkpoint in the existing user message decision. Keep the receive node and saved state compatible across upgrades. No new tables are required.

## Account lifecycle

- The application uses opaque, database-backed sessions instead of JWT bearer tokens. /auth/me reports remaining session seconds. Auth endpoints use Argon2 password hashes, ten-minute email codes and seven-day HTTP-only session cookies. Password resets revoke older sessions. OAuth uses authorization code flow with PKCE. Accounts with matching emails from another sign-in method are not automatically linked.
- Send credentials with browser requests and the X-Shadow-Request header set to 1 on POST, PUT, PATCH and DELETE. Only FRONTEND_URL is allowed for browser access. Deploy behind HTTPS with same-site frontend and API origins. Disable logging of callback query strings and request bodies.
- /organization submits or revises the signed-in user's request. Changing an individual account to an organization requires explicit convert_individual=true on submission. Rejected submissions require the current revision. /organization/dashboard requires approval. /admin/overview paginates accounts and requests separately. /admin/users/{id}/logins returns successful sign-ins. /admin/requests/{id} requires a status and revision, plus a reason for rejection.
- Set OPENAI_API_KEY in backend/.env and restart FastAPI to enable GPT-4o mini through langchain-openai. POST /organization/suggest-purpose requires a session and accepts organization_description (30–1500 characters) and optional organization_type. For other, supply other_organization_type. The model receives the description and resolved type label. It returns an editable purpose without saving the application. Five calls per minute per IP are allowed. Keep sensitive information out of descriptions. Organization notifications use best-effort background delivery. Before deploying across multiple workers, configure shared rate limiting and a durable mail queue with retries. Set a retention policy for login history.
- app/routers/endpoint exposes HTTP operations. app/services owns workflows. app/models, app/schemas and app/db hold persistence and validation. app/core and app/utils provide configuration and security. app/agents and app/prompts are reserved for later work.

Run `uv run pytest -q` and `uv run ruff check app migrations tests`. Tests use in-memory SQLite, mock email and Google identity responses, and check the registration choices against the frontend.
