# ShadowByte AI knowledge base · Part 1

- [x] Repository inspection
- [x] Database models and migrations
- [x] Pinecone provisioning
- [x] Namespace resolution
- [x] Embedding service
- [x] Document processing
- [x] Manual FAQ CRUD
- [x] Manual text CRUD
- [x] Date filtering
- [x] Bulk operations
- [x] Vector synchronization
- [x] Usage tracking
- [x] Backend API integration
- [x] Frontend implementation
- [x] Automated tests
- [ ] End-to-end verification

## Status and next task

Part 1 is implemented. Full live verification remains blocked. The current OpenAI project returned HTTP 403 model_not_found for text-embedding-3-small and listed no embedding models. Give OPENAI_API_KEY access to that model, restart the API and worker, then create a disposable individual chatbot. Upload a small text-based PDF, confirm Ready, inspect usage and authoritative retrieval, replace the PDF, delete only the disposable source and check the delete job reaches Deleted. The normal worker processes every eligible job, so use a development database. No customer knowledge was used for tests.

## Run locally

From backend/ with Python 3.13 and uv, run `uv sync`, `uv run alembic upgrade head`, `uv run alembic check` and `uv run python -m app.services.vectors`. The last command idempotently provisions or validates the shared managed serverless index. Run these processes in separate terminals.

| Directory | Command |
| --- | --- |
| backend/ | `uv run main.py` |
| backend/ | `uv run python -m app.worker` |
| frontend/ | `npm ci` on first setup, then `npm run dev` |

Use the existing backend/.env and session setup described in backend/README.md. Do not commit credentials. The browser uses NEXT_PUBLIC_API_URL only for the public API origin. Keep FRONTEND_URL, API_URL, DATABASE_URL and SESSION_SECRET configured. Backend settings and defaults are in app/core/config.py and .env.example.

- OPENAI_API_KEY, OPENAI_EMBEDDING_MODEL (text-embedding-3-small), OPENAI_EMBEDDING_DIMENSIONS (1536), EMBEDDING_BATCH_SIZE (64). Set OPENAI_EMBEDDING_PRICE_PER_1M_TOKENS to your verified USD rate. Missing pricing leaves costs unavailable. Usage is estimated with tiktoken. Successful responses are recorded per batch with Decimal prices and request IDs. Unknown provider billing after a transport failure cannot be inferred.
- PINECONE_API_KEY, PINECONE_INDEX_NAME (shadowbyte-ai-knowledge-v1), PINECONE_CLOUD (aws), PINECONE_REGION (us-east-1), PINECONE_UPSERT_BATCH_SIZE (100). Use a compatible dedicated index if changing model dimensions.
- KNOWLEDGE_CHUNK_SIZE (800 tokens), KNOWLEDGE_CHUNK_OVERLAP (120), KNOWLEDGE_MAX_UPLOAD_SIZE_MB (20), optional KNOWLEDGE_STORAGE (backend/.knowledge by default), FAQ_QUESTION_LIMIT, FAQ_ANSWER_LIMIT and reserved FAQ_GENERATION_MAX_SIZE_MB.

## Implementation

- backend/app/models/knowledge.py and migrations/versions/78f1894aadfd_knowledge.py add chatbots, knowledge_sources, knowledge_versions, knowledge_chunks, knowledge_faqs, knowledge_processing_jobs, knowledge_activity_logs and ai_usage_logs to shadowbyte. ab7c10385e24_stage_replacements.py adds temporary embedding bytes and staged replacement settings. Both revisions were applied. Alembic current reported ab7c10385e24 at head and check detected no drift.
- backend/app/routers/endpoint/knowledge.py, app/schemas/knowledge.py, app/main.py and app/services/{knowledge,knowledge_scope}.py reuse sb_session and X-Shadow-Request. Existing integer owner IDs give individual_<user_id> or organization_<organization_id>. Only the owner of the chatbot and, for an organization, its approved administrator have access in this phase. The organization identity remains separate from the owner. No team assignment UI. Existing local organization drafts remain separate.
- app/services/{documents,embeddings,vectors}.py and app/worker.py handle validation, private storage, token splitting and synchronization. One open job per source, PostgreSQL transaction advisory locks and deterministic IDs allow restart. Temporary embeddings are cleared after confirmed upsert. The current version stays eligible until replacement succeeds. Jobs retry transient failures with backoff and expose terminal failures for manual retry. Failed staged vectors are ineligible and cleaned on successful processing or deletion.
- Pinecone uses external dense cosine embeddings in field embedding. IDs use {source_uuid}:v{version}:chunk:{index}. Metadata includes chatbot_id, admin_id, account_type, optional organization_id, knowledge_source_id, knowledge_version_id, knowledge_type, version, source_title, optional original_filename and page_number, chunk_id, chunk_index, chunk_hash, content_hash, embedding_model, is_active, is_approved and Unix timestamps. Retrieval always checks the current version, time window, visibility, tenant and deletion in PostgreSQL. Complete chunk text stays in PostgreSQL.
- Bulk removal uses signed five-minute previews over actor, scope, filters and exact source snapshots. Calendar dates use the supplied IANA timezone and an exclusive next-day UTC boundary. Source removal is immediate. File removal and exact vector ID deletion are asynchronous. SQL versions, text, chunks and audit history remain soft-deleted. No undelete operation. Archive is reversible. Multi-host deployments need shared private storage, deployment-level upload controls and shared rate limiting. No OCR or malware scanning service is provided.
- frontend/app/knowledge/{knowledge-base.tsx,forms.tsx,client.ts,knowledge.module.css}, app/api-client.ts, account-type, individual and organization/dashboard provide the UI. Use /individual or /organization/dashboard#knowledge. Create persistent chatbots from Knowledge Base. Upload progress is separate from server job state.

## API

GET and POST /api/v1/chatbots list and create owned chatbots by workspace. Under /api/v1/chatbots/{chatbot_id}/knowledge use the following routes. See /docs for schemas. FAQ IDs are source IDs.

| Methods | Paths |
| --- | --- |
| GET, POST | /documents, /faqs, /texts |
| GET, DELETE | /documents/{source_id}, /faqs/{source_id}, /texts/{source_id} |
| PUT, GET respectively | /documents/{source_id}, /documents/{source_id}/download |
| PATCH | /faqs/{source_id}, /texts/{source_id}, /sources/{source_id}/status, /bulk/status, /bulk/validity |
| GET | /sources, /summary, /activity, /sources/{source_id}/versions, /jobs, /jobs/{job_id}, /usage/summary, /usage/history |
| POST | /faqs/bulk, /sources/{source_id}/retry, /sources/{source_id}/reindex, /bulk/preview, /bulk/delete, /bulk/archive, /bulk/reindex |

Send documents as multipart file with optional metadata JSON string. Manual content edits include both question and answer or title and content. List filtering supports q, knowledge_type, status, visibility, date_field, start, end, timezone, page, size, sort and direction. Usage accepts source_id and date range. Bulk requests carry filters and optional ids. Omit ids for all matches. Delete also requires confirm true and the preview token. HTTP 202 acknowledges queueing. Monitor jobs for actual completion.

## Verification

- backend/ `uv run pytest -q` passed 34 tests including tests/test_knowledge.py. One upstream langchain-community sunset warning. `uv run ruff check app migrations tests` passed.
- Configured PostgreSQL disposable PDF, lookup and confirmed deletion passed with test providers, then rolled back. Live Pinecone provisioning, scoped date search, fetch, upsert and exact deletion of a disposable test vector succeeded. Live OpenAI embedding remains blocked as described above.
- frontend/ `npm run lint` and `npm run build` including strict TypeScript passed. Chrome with isolated SQLite, test session and test providers checked 360, 390, 768 and 1440 px, chatbot creation, FAQ, TXT upload, dates, deletion, reload, text editing, visibility and history. No horizontal overflow at those widths. Both individual and approved organization workspaces passed the core browser journey. A fully live paid workflow remains unverified.

Parts 2 and 3 remain unstarted. Reserve AI-generated FAQs, human-approved answers, conversation and RAG generation, classification, human fallback, LangGraph and full analytics for later work.
