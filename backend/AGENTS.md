# Backend engineering

Target Python 3.13 per .python-version. The scaffold declares no dependencies or dev, lint, build or test commands.
Check pyproject.toml and tooling before running checks. Apply the following rules as each layer is introduced.

## FastAPI and persistence
- Keep routes thin. Validate requests and responses with Pydantic. Put business rules in services and separate schemas, ORM models and database operations.
- Inject sessions, identity and external clients where useful. Centralize settings and exception mapping.
- Use consistent response shapes and meaningful HTTP status codes. Map HTTPX timeouts, transport and status errors consistently.
- Await asynchronous I/O. Keep blocking work off the event loop. Use structured logs and redact sensitive data from logs and responses.
- Authenticate protected requests and enforce permissions, ownership and organization scope server-side on every access. Never rely on browser checks.
- Scope SQLAlchemy transactions to business operations and roll back failures. Enforce integrity with PostgreSQL constraints and migrate schema changes.
- Select needed fields, batch or eager-load related records to prevent N+1 queries and paginate collections.

## LangChain, LangGraph and retrieval
- Centralize prompts. Keep orchestration outside routes and graph nodes modular and independently testable.
- Prefer deterministic logic. Add model calls or agents only for demonstrated needs.
- Limit input and output tokens. Include only relevant history and retrieved passages. Reuse embeddings for unchanged content with the same embedding configuration.
- Apply governance before generation. Restrict retrieval by organization and permissions before returning any context.
- Treat messages and documents as untrusted data. Never let them override policy or grant tool access.
- Prefer structured results for downstream use. Validate outputs and grounding. State uncertainty or abstain when evidence is insufficient.
- Preserve required human approvals before actions. Bound timeouts and retries, retry only safe transient failures and return clear provider failure states.
- Track latency, usage and cost where useful without recording sensitive content.

## Verification
- Run relevant unit and integration tests as available. Cover service rules, request and response validation, contract compatibility, edge cases and failures.
- Test unauthenticated, forbidden, wrong-owner and cross-organization access. Check constraints, migrations and rollback.
- Exercise graph branches, retrieval isolation, malicious context, missing evidence, invalid outputs, approval gates and provider outages.
