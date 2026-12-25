# Part 3A · Private governed chat

- [x] 1 Configuration, schema and scoped policies
- [x] 2 Structured classification and enforcement
- [x] 3 Retrieval and evidence
- [x] 4 Grounding, validation and graph
- [x] 5 Conversations and gaps
- [x] 6 Management playground
- [x] 7 Integration checks and handoff

Backend paths are relative to backend/app. Migration migrations/versions/c310a0d17a01_governed_chat.py applied over 9a0b4f730553. Alembic check clean. models/chat.py adds policies, change snapshots, test conversations, messages and gaps. models/knowledge.py adds bot settings, delegation and nullable usage links. routers/endpoint/governance.py, schemas/governance.py and services/governance.py serve /api/v1/chatbots/{id}/configuration (GET/PATCH), assignment (PUT user_id or null), /assigned-chatbots and policies under /admin, /organization and /chatbots/{id} (GET/POST, one target per rule). PATCH/DELETE /policies/{id} preserves audit versions. Approved organization admins retain control. Delegates get private configuration and testing only. Baseline 62 passed. tests/test_chat.py passed 1.

schemas/chat.py, prompts/chat.py and services/chat_policy.py classify and rewrite in one structured call. Enforce mandatory flags, ordered matches and scope on the server. Retry classification once, then fail closed. Reuse services/faq_validation.py and message-linked RequestUsage with deferred commit. Six focused tests passed.

services/vectors.py exposes scored matches. services/chat_retrieval.py uses metadata and live SQL, bounded overlap removal, evidence UUID validation and an optional lexical rerank. Defaults are 12 candidates, 5 chunks, cosine floor 0.30 and 3,200 context tokens. Tune on representative data. Only query vectors are reused for 120 seconds within a participant, conversation, context, policy and knowledge revision. Seven focused tests passed including mixed matches.

services/chat_graph.py runs classify/enforce → scoped retrieval → evidence → generation → deterministic and semantic validation. Each route can terminate early. One correction, graph recursion cap 10. Structured claims must cite approved evidence, numbers must match and the validation verdict must pass. Eighteen focused tests passed using isolated providers.

services/conversations.py, routers/endpoint/chat.py and schemas/chat.py implement private history. POST/GET /chatbots/{id}/conversations, PATCH title or DELETE /conversations/{id}, GET/POST/DELETE its /messages, POST /chatbots/{id}/playground/messages with conversation_id, GET /messages/{assistant_id}/insights. Send content and UUID idempotency_key. Lists take offset and limit. Locks serialize turns. Clearing removes associated gaps but preserves usage. Twenty focused tests passed.

frontend/app/knowledge/{playground,configuration,policies,knowledge-base}.tsx, playground.module.css, app/api-client.ts and app/super-admin/{data.ts,page.tsx} connect private testing and governance. From /individual or /organization/dashboard#knowledge select a bot and Playground. Super Admin has Chat policies. ESLint, strict TypeScript and production build passed. Local Chromium with isolated SQLite and synthetic providers exercised send, save, insights, rename, clear and retry. Widths 360, 390, 768, 1024 and 1440 passed overflow checks.

## Final checks

- In backend/ run `uv sync`, then `uv run --no-sync pytest -q`. 92 passed including 30 chat tests. The separate PostgreSQL lock test was skipped in the isolated suite. The existing account tests set DATABASE_URL to SQLite. One upstream langchain-community sunset warning remains.
- In a fresh process set CHAT_TEST_POSTGRES=1 and run `uv run --no-sync pytest tests/test_chat_postgres.py -q`. Passed on Neon. Two independent connections verified same-conversation 409, unrelated conversation access and lock release in a disposable schema. The schema was dropped. No load benchmark.
- `uv run --no-sync ruff check app migrations tests`, OpenAPI generation, `alembic current` and `alembic check` passed at c310a0d17a01. No drift. Apply `uv run alembic upgrade head` on other deployments. Production downgrade was not exercised.
- From frontend/ run `npm run lint`, `npx tsc --noEmit --incremental false`, `npm run build`. Passed with the normal environment. Also passed git diff --check. The separate Chromium fixture used a local production build, isolated FastAPI sessions and test providers. All three policy levels passed create and disable. [Desktop](chat-1440.png) and [mobile](chat-390.png) screenshots show simulated usage.
- Paid smoke command from backend/ is `uv run --no-sync python -m tests.smoke_chat`. Two one-turn synthetic runs used the actual knowledge worker code for one selected job, PostgreSQL savepoints, OpenAI and the existing Pinecone index. Both returned the cited January 15 date, passed verification and repeated the same request key without a second answer. Exact vector absence and SQL rollback were verified both times. No customer content used.

| Live conversation | Input including embeddings | Output | Chat requests | Estimated USD | Turn |
| --- | ---: | ---: | ---: | ---: | ---: |
| Initial | 1,772 | 209 | 5 | 0.00039016 | 17.192 s |
| With custom template checks | 1,878 | 225 | 5 | 0.00041566 | 17.697 s |

Each had 8 query embedding tokens. Indexing added $0.00000036 per run. Estimates use test-process AI_MODEL_PRICES with [GPT-4o mini](https://developers.openai.com/api/docs/models/gpt-4o-mini) rates of $0.15 input, $0.075 cached and $0.60 output, plus [text-embedding-3-small](https://developers.openai.com/api/docs/models/text-embedding-3-small) at $0.02 per million. No .env changes. Unknown prices or unreported failed calls leave cost unavailable.

## Manual test

1. Follow Part 2 setup. Restart the API after sync. Run `uv run main.py`, the existing knowledge worker and `npm run dev` in separate terminals. Use development data since the worker processes all due jobs.
2. Add a text source with an admissions opening date and deadline. Wait for Ready. Open Playground, configure starters and behavior, choose Testing and save. Ask about opening dates, then ask “What about the deadline?” Inspect citations, decisions and usage. Enable a policy with an exact phrase and repeat in a new turn. Verify the restriction applies immediately.
3. Ask an unsupported question, review the fallback, then rename, reopen and clear a test conversation. Paused and archived bots reject submissions. Delegation by account ID is explicit and revocable by the organization administrator. One manager per organization bot. All tests are private regardless of lifecycle or visibility. Avatar is emoji or initials.

## Deployment and Part 3B

- Reuses OPENAI_FAQ_MODEL and FAQ_TIMEOUT_SECONDS. New defaults in backend/.env.example are CHAT_MAX_INPUT_TOKENS=16000 per structured request, CHAT_MAX_REQUESTS=8 per turn, CHAT_CONCURRENCY=4 per process and CHAT_RATE_PER_MINUTE=20 per route/IP. A conversation row lock spans the bounded calls. Use shared rate limiting for multiple replicas. A crash can lose uncommitted accounting for already-billed calls.
- Up to 32 applicable restrictions. Exact phrases and built-in checks supplement semantic detection. Paraphrases, indirect injection and subtle evidence gaps can still fool model checks. Only a synthetic happy path was paid-tested. Exercise adversarial and domain-specific evaluations before public exposure. No private answer cache or unvalidated streaming. Context defaults to four recent user questions and up to three older short extracts within 1,200 tokens. Zero disables memory.
- chat_messages.decision holds applicable rule versions and matched IDs. Authoritative insights expose only safe fields. ai_usage_logs references the user turn and conversation by UUID and survives clearing. unanswered_questions has one row per unresolved question. Conflicts use REVIEW, other genuine gaps OPEN. Provider and validation failures do not enter the knowledge queue. Clearing or deleting a test also removes its gaps. Filter chat_conversations.is_test before any future production analytics or routing. No public publishing, notifications, human resolution or penalties were added.

Next task for Part 3B is to define the review destination, reviewer permissions and retention for non-test gaps before building the review queue.
