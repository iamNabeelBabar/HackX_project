# ShadowByte AI API

From backend/ with Python 3.13 and uv installed, run `uv sync`. Copy .env.example to .env only for a new environment. Set a long random SESSION_SECRET, a PostgreSQL DATABASE_URL, the Google web client credentials, a Resend key and verified EMAIL_FROM, and one SUPER_ADMIN_EMAIL. Never commit .env. Only the verified account matching that email receives administrator access. No accounts are seeded.

Run `uv run alembic upgrade head` before starting the server. The initial migration creates the shadowbyte schema and application tables. The database role must be able to create the schema. Use a migration role for deployment and restrict runtime grants to the app schema. For later revisions inspect generated migrations before applying them. Check the schema with `uv run alembic check`.

Run `uv run main.py` from backend/. The local server uses the port in `API_URL` and stays running until you press Ctrl+C. Swagger is at http://localhost:8000/docs. Keep the browser on localhost. Set API_URL and the frontend NEXT_PUBLIC_API_URL to the same backend origin. To use port 8001 change both values and restart both apps. Google needs exact callback URLs at /auth/google/callback on each backend origin. While the OAuth app is in testing, add each Google account to the test user list.

## Account lifecycle

- The application uses opaque, database-backed sessions instead of JWT bearer tokens. /auth/me reports remaining session seconds. Auth endpoints use Argon2 password hashes, ten-minute email codes and seven-day HTTP-only session cookies. Password resets revoke older sessions. OAuth uses authorization code flow with PKCE. Accounts with matching emails from another sign-in method are not automatically linked.
- Send credentials with browser requests and the X-Shadow-Request header set to 1 on POST. Only FRONTEND_URL is allowed for browser access. Deploy behind HTTPS with same-site frontend and API origins. Disable logging of callback query strings and request bodies.
- /organization submits or revises the signed-in user's request. Changing an individual account to an organization requires explicit convert_individual=true on submission. Rejected submissions require the current revision. /organization/dashboard requires approval. /admin/overview paginates accounts and requests separately. /admin/users/{id}/logins returns successful sign-ins. /admin/requests/{id} requires a status and revision, plus a reason for rejection.
- The organization form uses local purpose suggestions. Organization notifications use best-effort background delivery. Before deploying across multiple workers, configure shared rate limiting and a durable mail queue with retries. Set a retention policy for login history.
- app/routers/endpoint exposes HTTP operations. app/services owns workflows. app/models, app/schemas and app/db hold persistence and validation. app/core and app/utils provide configuration and security. app/agents and app/prompts are reserved for later work.

Run `uv run pytest -q` and `uv run ruff check app migrations tests`. Tests use in-memory SQLite, mock email and Google identity responses, and check the registration choices against the frontend.
