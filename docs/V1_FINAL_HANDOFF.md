# ShadowByte AI V1 handoff

V1 connects the existing account, knowledge and governed LangGraph services to published chat. Use [Part 1](PART_1_HANDOFF.md), [Part 2](PART_2_HANDOFF.md) and [Part 3A](PART_3A_HANDOFF.md) for ingestion, FAQ review, AI accounting and the private test console.

## Local verification session

An earlier API was already running on port 8000 without the V1 endpoints. For this session the preview uses [localhost:3001](http://localhost:3001) and the API at [localhost:8001](http://localhost:8001/docs). The worker is running with those origins. The preview uses the configured database, storage and services. Actions here affect real data. It uses a temporary copy of the production build and lasts while the local processes run. Open the app using `localhost` to match the allowed origin. Use email login for the preview unless the alternate callback URL is registered with Google.

The project build retains its original API settings. When using the normal ports below, restart any older API first. Run one worker for the local setup and keep its frontend URL consistent with the application so emailed links reach the right host.

## Run locally

Use Python 3.13, uv, PostgreSQL and the project's Node/npm toolchain. On a new installation, populate `backend/.env` using `.env.example` as a guide. Preserve any existing credentials. Run each block in its own PowerShell terminal from the repository root.

```powershell
Set-Location backend
uv sync
uv run alembic upgrade head
uv run main.py
```

```powershell
Set-Location backend
uv run python -m app.worker
```

```powershell
Set-Location frontend
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The local API runs on port 8000. For production, set the frontend API URL before `npm run build` and serve with `npm start`. Use HTTPS and place the frontend and API on compatible origins for authenticated cookies. Restart the API and worker after upgrades. The worker processes all pending knowledge and FAQ jobs. Without it, approved answers remain in the queue.

### Settings

| Variables | Use |
| --- | --- |
| `DATABASE_URL`, `SESSION_SECRET` | PostgreSQL and a stable secret of at least 32 characters. |
| `FRONTEND_URL`, `API_URL`, `NEXT_PUBLIC_API_URL` | Exact app origin, backend URL and frontend build setting. Local defaults are http://localhost:3000 and http://localhost:8000 for both API settings. |
| `SUPER_ADMIN_EMAIL`, `RESEND_API_KEY`, `EMAIL_FROM` | Platform administrator, signup codes and optional reply notifications. Use a verified sender. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional Google login. |
| `OPENAI_API_KEY`, `OPENAI_FAQ_MODEL`, `OPENAI_EMBEDDING_MODEL`, `OPENAI_EMBEDDING_DIMENSIONS` | Structured responses and embeddings. Tested with gpt-4o-mini and text-embedding-3-small at 1536 dimensions. |
| `PINECONE_API_KEY`, `PINECONE_INDEX_NAME`, `PINECONE_CLOUD`, `PINECONE_REGION` | Keep the existing index and compatible vector configuration. |
| `KNOWLEDGE_STORAGE` | Defaults to backend/.knowledge. Both processes need access to the same persistent files. |
| `CHAT_RATE_PER_MINUTE`, `CHAT_CONCURRENCY`, `CHAT_MAX_REQUESTS`, `CHAT_MAX_INPUT_TOKENS` | Defaults are 20 per IP per limited route, 4 concurrent turns per process, 8 provider calls and 16,000 input tokens. |
| `AI_MODEL_PRICES` | Optional JSON rates in USD per million tokens. Set in the API and worker for cost estimates. Totals with missing prices are unavailable. Existing records keep their original cost. |

The paid verification set these example rates in its process only. Check your provider rates before using them. See [Part 3A](PART_3A_HANDOFF.md) for the pricing references.

```dotenv
AI_MODEL_PRICES={"gpt-4o-mini":{"input":"0.15","cached_input":"0.075","output":"0.60"},"text-embedding-3-small":{"input":"0.02"}}
```

## Product walkthrough and acceptance checks

1. Register through `/organization/sign-up`, enter the email code, submit an organization and approve it under **Organizations** in `/super-admin`. The individual workspace is at `/individual`. Approved organizations use `/organization/dashboard`.
2. Create a chatbot, upload a document in **Knowledge Base** and wait for **Ready**. Open configuration, set its purpose, welcome text, avatar, starters, retrieval types, citation preference and visibility. Publication requires valid configuration and at least one eligible indexed chunk. A paused bot goes through the same checks on reactivation.
3. Publish, use **Copy Link** or **Open Chatbot** and visit `/chat/{public_id}`. Public bots also offer **Copy Embed Code**. Paste the iframe into a website and send a question. Pause and reactivate to verify that the same link stops working and becomes available again.
4. Ask a question covered by the document, inspect the citation, copy the answer and try history, retry and new conversation. Ask an unknown question. Under **Unanswered Questions**, edit the question and answer, optionally improve the wording, then choose **Save & Add to Knowledge**. Review failures leave the record open. Successful indexing in Pinecone resolves it and posts a team reply. A failed job can be retried. Ask a paraphrase from another browser and confirm the new source is cited.
5. For another unknown question, use **Reply Privately**. Only the original conversation receives it. Check that the knowledge count remains unchanged. Signed-in users can opt into email per conversation. Notifications contain a link and omit the answer. Use **Check replies** to refresh the thread.
6. Use **Chat policies** in Super Admin for platform restrictions. Leave the target blank for all bots or use a chatbot ID from the owner workspace for a specific bot. Add one targeted rule per selected bot. Organization admins and owners can add narrower restrictions. Under **Rejected Questions**, inspect the reason, date, warning count and suspension, then restore access. By default three qualifying blocks suspend that identity on that bot for 30 days. Categories, threshold and duration are configurable. A warning requires a high-risk policy violation and a matching dangerous request or prompt injection in the original input. Ordinary refusals, knowledge gaps and provider failures do not count.
7. Compare each dashboard with its scoped data. Active means published with a share ID. Conversation and question metrics exclude test chats. Delivered human replies count as answered. Open and indexing questions count as unanswered. Resource counts exclude deleted sources. Token usage includes chargeable test and indexing work.

### Access and integration

- Public chat uses a random browser credential per bot in `X-Chat-Visitor`. Authenticated sessions take precedence and have separate histories. Authenticated visibility accepts signed-in users. Private visibility is limited to the owner or assigned manager. Organization visibility uses the approved administrator and assigned manager because the current model has no wider membership list.
- `/api/v1/shared/{public_id}` exposes identity, conversations, notification preferences and messages. Access is checked server-side. Writes require the existing origin and `X-Shadow-Request` protections. Message submissions carry an idempotency key. Internal evidence and policy diagnostics stay in the test console.
- `/api/v1/chatbots/{chatbot_id}` retains configuration and adds publication, unanswered, rejected and access restoration endpoints. `/api/v1/dashboard` scopes aggregates to individual, organization or platform permissions.
- Migration `d81f40cbe721` follows `c310a0d17a01`. It adds publication IDs, visitor access records, notification preferences and human review fields. Existing test conversations remain separate.

## Answer validation

The private test console and published chat use the same response format. The model writes ordered sentences with supporting chunk IDs. The graph assembles the user-facing text directly from these sentences, checks citations and exact figures, and sends the same text to an independent verifier. This prevents discrepancies between a separately generated summary and its supporting claims. A failed check supplies specific feedback for one correction. The private Insights panel displays feedback for new validation failures. Historical messages are unchanged.

Replayed a multi-part admissions question against the original authorized sources in both graph modes. Both returned a grounded answer with two citations on the first draft. The diagnostic sessions rolled back without changing the chatbot or chat history. The regression suite also checks that unsupported quantities are withheld.

## Final verification

| Check | Result |
| --- | --- |
| Alembic upgrade, current and check | Applied to PostgreSQL, head `d81f40cbe721`, no pending operations. |
| Ruff and pytest | Ruff clean. 104 passed, one opt-in test skipped. The separate PostgreSQL concurrency run passed. One upstream langchain-community deprecation warning. |
| Frontend | ESLint, standalone TypeScript and production build passed with the normal API configuration. |
| Live API journey | Passed registration, approval, creation, upload, indexing, configuration, publishing, grounded answer, missing knowledge, owner approval, reindexing and cited reuse by a second visitor. Also verified blocking, private reply isolation, dashboard counts and pause. |
| Local Chromium | Checked owner publication and copy controls, review, AI wording action, two visitors, citations, history, new chat, embedded send and response, pause/reactivation and role dashboards. Checked widths 360, 390, 768, 1024 and 1440. Browser tests used isolated data and provider doubles. |

The live API run used FastAPI TestClient, Neon PostgreSQL, OpenAI and Pinecone. The first answer cited January 15. A second visitor received **Cedar Gate** from the newly approved source. The run used 9,448 tokens and an estimated $0.00180074 including indexing and review. Signup codes were captured locally and notifications intercepted. The synthetic SQL transaction was rolled back, both test vectors were deleted and their absence was checked. Temporary uploads were removed.

Published turns combine evidence evaluation and drafting in one structured response. They retain a separate answer validator, policy checks, source authorization and a final permission check. Per-turn accounting skips two unrelated resource counts. Compared with the earlier roughly 17-second samples, the two live grounded answers took **13.52 s** and **15.00 s** with four and five provider requests respectively. Two unknown questions took about 9 s each and a block took 3.70 s. These are backend samples. Retries, provider latency and load can change the result.

[Shared chat on mobile](v1-shared-390.png) · [Desktop chat](v1-shared-1440.png) · [Mobile review](v1-review-390.png) · [Desktop review](v1-review-1440.png)

### Reproduce verification

```powershell
Set-Location backend
uv run alembic current
uv run alembic check
uv run ruff check app migrations tests
uv run pytest -q
$env:CHAT_TEST_POSTGRES="1"
uv run pytest tests/test_chat_postgres.py -q
Remove-Item Env:CHAT_TEST_POSTGRES
```

The separate PostgreSQL test needs permission to create and drop its disposable schema. To repeat the **paid** API journey from the backend directory, run `uv run python -m tests.smoke_platform` with test credentials. It processes its own jobs, uses a disposable namespace and intercepts email. Real model output can vary.

```powershell
Set-Location frontend
npm run lint
npx tsc --noEmit --incremental false
npm run build
```

The platform regression tests also cover assignment removal, cross-organization access, opt-out before indexing completes, per-IP throttling across guest credentials, hidden citations, failed indexing and retry, and configurable warning categories and durations.

## Remaining limits

- Live Resend delivery, external website deployment, non-Chromium browsers and load testing remain unverified. Notifications are best effort.
- Clearing guest storage creates a new identity and loses access to its history. Storage-restricted frames may retain identity only in memory. Use authenticated visibility for durable per-account enforcement. Rate and concurrency limits are process-local.
- Policy classification and wording checks depend on the model. Administrators should review generated wording and rejected cases. Only publish material suitable for the bot's entire audience.
- The existing organization setup draft in browser storage does not automatically become a published chatbot. Create or select the persisted bot in the workspace.

