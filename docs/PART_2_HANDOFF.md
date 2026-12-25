# ShadowByte AI Part 2 | Knowledge intelligence

Part 2 is implemented and verified for the cases below. No Part 3 work was started. See [Part 1](PART_1_HANDOFF.md) for ingestion, manual knowledge, retention and bulk operations. Its earlier OpenAI access failure was superseded by the previous Part 2 live smoke run.

## Completion checklist

- [x] Audit the existing uncommitted implementation and reproduce the 51-test baseline.
- [x] Check structured output, evidence, duplicate and conflict handling, permissions and human approval.
- [x] Verify cancellation, retries, replacement, retrieval, accounting and disposable cleanup.
- [x] Check live PostgreSQL migrations and reconcile reporting with a rolled-back fixture.
- [x] Exercise the production frontend at 360, 390, 768, 1024 and 1440 CSS pixels.
- [x] Run automated checks, review the working tree and document limitations.

## Run and configure

From `backend/` with Python 3.13, use `uv sync` on first setup. Run `uv run main.py` and `uv run python -m app.worker` separately. The worker consumes **all** due knowledge and FAQ jobs. Use an isolated database for development and shared private `KNOWLEDGE_STORAGE` for API and worker. From `frontend/` use `npm ci` on first setup, then `npm run dev` or `npm run build` and `npm start`.

Use `backend/.env.example` and `app/core/config.py` as the settings reference. Keep `DATABASE_URL`, `SESSION_SECRET`, `OPENAI_API_KEY`, `PINECONE_API_KEY` and `SUPER_ADMIN_EMAIL` server-side. Configure `FRONTEND_URL`, `API_URL` and the browser's `NEXT_PUBLIC_API_URL`. The API uses the existing session and requires `X-Shadow-Request: 1` on mutations.

- Defaults are `OPENAI_FAQ_MODEL=gpt-4o-mini`, `OPENAI_EMBEDDING_MODEL=text-embedding-3-small`, `OPENAI_EMBEDDING_DIMENSIONS=1536`. Keep the existing managed Pinecone index, region and cosine field. No reprovisioning required.
- `FAQ_GENERATION_MAX_SIZE_MB` caps AI generation at 2 MiB. Normal `KNOWLEDGE_MAX_UPLOAD_SIZE_MB` remains 20 by default. FAQ defaults include 48,000 document tokens, 250,000 characters, 4,000 tokens per batch, 20 suggestions per job, 1,000 question and 16,000 answer characters and a 45-second timeout. Increment `FAQ_POLICY_VERSION` when validation rules change.
- `AI_MODEL_PRICES` maps model names to USD per million tokens using `input`, `cached_input` and `output`. Embedding pricing falls back to `OPENAI_EMBEDDING_PRICE_PER_1M_TOKENS` when the model has no entry. Use verified rates only. No configured prices or credentials changed. Optional `FAQ_JOB_BUDGET_USD` checks estimated spend for job-linked calls and requires complete pricing. Separate document and publication indexing are outside this estimate.

## Implementation and workflow

Paths below are relative to `backend/app/` unless specified.

- `models/knowledge.py` maps the shared knowledge records, jobs, drafts and usage. Alembic revisions `78f1894aadfd` and `ab7c10385e24` precede `9a0b4f730553`, which adds `faq_generation_jobs`, `faq_generation_drafts` and extends `ai_usage_logs` in `shadowbyte`. Existing migrations preserved. On a new database apply `uv run alembic upgrade head`.
- `routers/endpoint/{knowledge,intelligence}.py`, `services/knowledge_scope.py` and `services/faq_review.py` enforce owner, approved organization, chatbot, actor, source and job boundaries. Mutations lock the chatbot. Generation uploads start inactive and use the existing extraction pipeline. Existing documents retain their visibility.
- `services/faq_jobs.py` estimates from extracted chunks, waits for confirmation, then generates in batches. The same actor, chatbot, version, options, model and policy reuse a job. The shared worker uses PostgreSQL advisory locks and committed cursors. Each generated batch persists its validation actions. A changed schedule invalidates a cancelled call's result, even after an immediate retry. Chat transient errors get two retries per step. Ingestion permits three retries. The OpenAI SDK retries are disabled.
- `prompts/faq.py`, `schemas/intelligence.py` and `services/faq_validation.py` use strict Pydantic JSON schema with `ChatOpenAI.with_structured_output`. `Generated` contains up to 20 `Candidate` objects. Improvement and regeneration return one candidate. Required fields include bounded question, answer, category, one to four distinct canonical chunk UUIDs, quote and nullable page. `Verdict` requires relevance, completeness, support, ambiguity, restriction and sensitivity flags, a reason, and a consistent NONE, DUPLICATE or CONFLICT reference. Documents are untrusted. No confidence threshold grants approval.
- Local checks cover batch and version membership, page, verbatim quote after whitespace normalization, numbers, restricted content and exact matches. Eligible knowledge triggers scoped vector comparison. One structured verdict checks grounding, relevance and semantic comparisons. An unavailable comparison stays pending. Changes to relevant knowledge, validity windows, model, policy or draft content invalidate prior checks. Verdicts are never copied across siblings. Existing reviews may require revalidation after this update.
- Only explicit human approval of valid drafts or a confirmed single replaceable FAQ conflict publishes a version. Approval checks source version and comparison state again. Repeated approval returns the existing source. Editing an approved AI FAQ opens a separate review. `services/knowledge.py`, `worker.py`, `services/{documents,embeddings,vectors}.py` stage replacements, reuse embeddings, synchronize exact IDs and keep the old version active until indexing succeeds. Drafts have no searchable chunks. Pinecone matches are rechecked in SQL for namespace, chatbot, current version, visibility, validity and deletion.
- `services/{ai_usage,usage_report,purpose}.py` and `schemas/usage.py` record and report chat, comparison, embedding and purpose calls. Each attempt has a unique identifier with atomic duplicate suppression, status, duration, usage source and immutable rate snapshot. Decimal cost is `((input - cached) * input_rate + cached * cached_rate + output * output_rate) / 1000000`. Cached and embedding tokens are subsets of input. Missing applicable prices or unknown failed-call usage make the affected total unavailable. History distinguishes reported, estimated and unknown counts. Date bounds include local start and exclude the next local midnight in the supplied IANA timezone.
- `frontend/app/knowledge/` contains `knowledge-base.tsx`, `forms.tsx`, `faq-review.tsx`, `ai-usage.tsx`, `individual.tsx`, `client.ts` and CSS modules. Entry points are `/individual`, `/organization/dashboard#knowledge`, the organization usage view and `/super-admin` usage view. `app/account.tsx` supports pausing requests during incomplete date ranges. Background library polling stops during review. Usage includes daily, operation, chatbot and model views with paginated history.

## API

`GET /api/v1/ai-usage` accepts workspace (individual, organization or platform), chatbot_id, source_id, model, operation, start, end, timezone, page and size. Platform access requires Super Admin. Other views are scoped server-side. The existing `POST /organization/suggest-purpose` also records usage.

The following paths are relative to `/api/v1/chatbots/{chatbot_id}/knowledge`. See FastAPI `/docs` for contracts. A 202 response acknowledges queueing.

| Method | Path | Payload or result |
| --- | --- | --- |
| GET | `/faq-generation/defaults`, `/faq-generation` | Defaults and paginated job history |
| POST | `/faq-generation/documents`, `/faq-generation/estimate`, `/faq-generation` | Multipart file, Estimate, Start with job_id |
| GET | `/faq-generation/{id}`, `/faq-generation/{id}/drafts` | GenerationOut and DraftOut list |
| POST | `/faq-generation/{id}/cancel`, `/faq-generation/{id}/retry` | GenerationOut |
| PATCH | `/faq-drafts/{id}` | Edit question, answer and category |
| POST | `/faq-drafts/{id}/improve`, `/regenerate` or `/validate` under the same draft | Improve action or empty body |
| POST | `/faq-generation/{id}/approve`, `/faq-generation/{id}/discard` | Approval or Choices with unique ids. Replacement requires boolean replace_conflicts |
| POST | `/faqs/{source_id}/revision` | Review copy with original evidence |
| GET | `/usage/summary`, `/usage/history`, `/usage/daily`, `/usage/by-model`, `/usage/by-operation`, `/usage/by-chatbot` | Chatbot-specific metrics |

## Verification and limits

- Final `uv run --no-sync pytest -q` passed **62 tests**. One upstream langchain-community deprecation warning. Ruff on app, migrations and tests passed. Coverage includes malformed output, injection, stale sources, cross-tenant access, retry limits, failed embedding recovery, cancellation during generation, revision, duplicate approval, retrieval and deletion.
- Live Neon returned `9a0b4f730553 (head)` and no drift with Alembic current and check. `uv run --no-sync python -m tests.test_usage_report` verified two synthetic requests, 150 input including 40 cached and 50 embedding, 30 output, 180 total and $0.000141. All breakdowns, history, Karachi midnight, deduplication, missing rates and failures reconciled. Rollback and absence of test records were checked.
- Live Pinecone on the existing index passed worker upsert, filtered retrieval of the approved FAQ and exact deletion in a random test namespace. Both IDs were confirmed absent. This run used SQLite, synthetic embeddings and mocked chat. The prior handoff records live OpenAI structured generation and validation, 1,536-dimensional embeddings, four reported requests and cleanup. It also records a rolled-back PostgreSQL workflow with test providers. Paid calls were not repeated.
- Frontend ESLint, `tsc --noEmit --incremental false`, production build and `git diff --check` passed. Local Chromium exercised the individual workspace at all five widths against isolated FastAPI/SQLite and test providers. Upload, existing document reuse, configuration, progress, editing, improvement, regeneration, approval, conflict replacement, history, date/model/operation filters and loading, empty and forced error states passed. Each final run reconciled 14 requests, 1,223 tokens and $0.00126106. No horizontal overflow or overlapping duplicate requests observed. Organization and platform authorization were tested through the API. Their browser shells were not rerun.
- No known Part 2 blocker. Semantic checks are bounded and can miss paraphrases. Keep human review mandatory. An in-flight provider request may still be billable after cancellation. Durable scheduling cannot guarantee exactly-once external calls across a crash. No concurrent load test or new all-live paid run was performed.
- Part 3 can build on the existing permission resolver, approved-version SQL checks, scoped vector search and request accounting. Keep drafts and stale vectors out of context, preserve source attribution and enforce governance before answering. Conversation orchestration, fallback and escalation remain outside Part 2.
