# ShadowByte AI

**Build a chatbot from your own documents, publish it to the right audience, and turn unanswered questions into reviewed, reusable answers.**

ShadowByte AI helps individuals and organizations answer recurring questions from a shared knowledge base. Visitors can inspect sources, revisit conversations, and receive replies from a human reviewer. Owners decide which answers become available to future visitors and which stay private.

**Project status** · Core workflows implemented · Separate indexing worker required · Production verification still open

[Product tour](#product-tour) · [Feature status](#feature-status) · [Architecture](#architecture) · [Local setup](#local-setup) · [Verification](#verification) · [Remaining work](#remaining-work)

**Suggested GitHub topics**

`ai-chatbot` `retrieval-augmented-generation` `knowledge-base` `human-in-the-loop` `document-question-answering` `multi-tenant` `nextjs` `typescript` `fastapi` `python` `langgraph` `langchain` `postgresql` `pinecone` `openai`

## Product tour

Imagine a school publishes an admissions chatbot. A parent asks **“Which gate should we use for the open house?”** The admissions guide gives the date but leaves out the entrance. The chatbot can flag the missing information for staff. A reviewer confirms **“Use Cedar Gate”**, approves the answer, and waits for indexing. A second visitor can then ask about the entrance and receive an answer citing the approved source.

| Step | What the team does | What the visitor gets |
| --- | --- | --- |
| **1. Build** | Create a chatbot, define its purpose, and add documents or written answers. | A focused assistant with a welcome message and suggested questions. |
| **2. Test** | Use the private playground to inspect retrieved passages, policy decisions, and citations. | Test conversations stay out of the published inbox and visitor activity metrics. |
| **3. Publish** | Choose visibility, publish a share link, or embed a public chatbot on a website. | A chat experience with history, follow-up questions, and sources when enabled. |
| **4. Review** | Investigate missing information, ask for clarification, or reply privately. | The visitor can return to the original conversation for a reply. |
| **5. Improve** | Approve reusable answers and monitor indexing. | Future conversations can retrieve the new source, subject to access, evidence, and policy checks. |

### Screenshots

These repository captures show earlier versions of the interface. The updated inbox uses a two-panel editor. If your checkout shows the older review queue, the new inbox controls described below require the frontend update that includes `frontend/app/knowledge/inbox.tsx`.

| Screen | Desktop | Mobile |
| --- | --- | --- |
| Shared visitor chat | [View desktop](docs/v1-shared-1440.png) | [View mobile](docs/v1-shared-390.png) |
| Question review | [View desktop](docs/v1-review-1440.png) | [View mobile](docs/v1-review-390.png) |
| Chat playground | [View desktop](docs/chat-1440.png) | [View mobile](docs/chat-390.png) |

## Feature status

**Implemented** means the feature has an application workflow in this repository. Live delivery, provider credentials, and deployment checks are tracked under [Remaining work](#remaining-work).

| Area | Implemented capabilities | Important boundary |
| --- | --- | --- |
| **Accounts** | Email verification, password sign-in and recovery, Google sign-in, session expiry, and logout. | Email and Google sign-in require their respective credentials. |
| **Organizations** | Registration, editable chatbot purpose suggestions, administrator approval, rejection reasons, and resubmission. | Organization approval unlocks the workspace. The owner still creates and publishes a chatbot. |
| **Chatbot management** | Purpose, welcome message, suggested questions, memory, citation preferences, retrieval settings, publication, pause, and reactivation. | Publication requires a valid configuration and eligible indexed knowledge. |
| **Knowledge base** | Text-based PDF, Word DOCX, and plain text TXT uploads, manual text, frequently asked questions, source versions, validity dates, archiving, reindexing, and deletion. | The API and worker need access to the same private files. |
| **Artificial intelligence (AI) drafting** | Generate frequently asked questions from documents, edit drafts, improve wording, validate, approve, or discard. | Generated drafts require human approval before publication. |
| **Visitor chat** | Shared links, public website embeds, conversation history, copy, retry, source inspection, and optional reply notifications. | Guest history depends on browser storage. Signed-in histories are separate. |
| **Answer quality** | Contextual question rewriting, scoped retrieval, evidence evaluation, citation checks, answer validation, and fallback when evidence is insufficient. | Model checks can miss errors. Review consequential facts before publication. |
| **Human review** | Open and Resolved tabs, search, sorting, repeat counts, draft saving, wording suggestions with undo, private replies, clarification, decline, and indexing retry. | Only approved shared answers enter the knowledge base. |
| **Permissions and policies** | Manager assignments, access requests, layered instructions, blocked-question review, warnings, suspensions, and access restoration. | Access to the management workspace and the published conversation are checked separately. |
| **Analytics** | Individual, organization, and platform dashboards, question outcomes, conversation activity, token usage, and estimated costs. | Cost estimates require configured model prices. Test and indexing work can consume tokens. |

### Roles and access

| Role | Main responsibilities | Entry point |
| --- | --- | --- |
| **Visitor** | Ask questions, inspect available sources, and check for replies. | `/chat/{public_id}` |
| **Individual owner** | Manage personal chatbots, knowledge, instructions, questions, and usage. | `/individual` |
| **Organization administrator** | Manage organization chatbots, permissions, access requests, analytics, and settings. | `/organization/dashboard` |
| **Assigned manager** | Manage the chatbots assigned to their account within the permissions granted. | Assigned chatbot in the workspace |
| **Super administrator** | Review organizations, inspect accounts and sign-ins, manage platform restrictions, and monitor platform activity. | `/super-admin` |

**Published chatbot visibility** controls who can open the shared conversation.

| Visibility | Who can chat |
| --- | --- |
| **Public** | Guests and signed-in visitors. Public chatbots also support website embedding. |
| **Authenticated** | Signed-in users. |
| **Organization** | Signed-in users with approved email access, including managers using the shared link. |
| **Private** | The owner and assigned managers. |

### How an unanswered question becomes knowledge

| Reviewer action | Effect on the original conversation | Available to future visitors? |
| --- | --- | --- |
| **Save draft** | Stores the edited question and answer without sending a reply. | No |
| **Improve wording** | Suggests an editable revision. The reviewer can undo it. | No |
| **Reply privately** | Sends the answer to the original conversation. | No |
| **Clarify** | Asks one follow-up question. Conversation memory must be enabled. | No |
| **Decline** | Sends a standard decline message and closes the review. | No |
| **Save & add to knowledge** | Validates the answer, queues indexing, and posts the approved reply when indexing succeeds. | **Yes, after successful indexing** |

### Managing questions

Chatbot owners and organization administrators can use **Add FAQ** to create an entry in Knowledge Base without creating a visitor conversation. Open questions accept question-only drafts. In Resolved, use **Edit question & answer** on published entries to update the existing source. The prior version remains available until reindexing succeeds. Revisions do not send another reply.

**Delete question** removes the inbox record and withdraws its linked approved source from retrieval. Earlier chat messages remain intact. Deletion is unavailable during active indexing. Private replies, clarifications, and declines remain part of the original conversation and cannot be rewritten.

**Resolved does not always mean published.** Private replies, clarification requests, and declines also appear under Resolved. An indexing failure stays in Open for retry. Repeated questions remain separate so replies reach the correct conversation. Saved drafts reopen in private mode after a page reload.

For a shared answer, retrieval checks the standalone question and the edited knowledge base question alongside semantic search. This improves repeat matches even when vector search misses the approved answer. Paraphrases still depend on retrieval quality. Policies, source validity, and permissions still apply.

## Architecture

ShadowByte AI uses **retrieval-augmented generation (RAG)**. The system finds relevant passages in approved sources and uses them to draft and check a response. Publishing an answer updates the searchable knowledge base without retraining a model.

```mermaid
flowchart TD
    Visitor[Visitor or workspace user] --> Web[Next.js web application]
    Web --> API[FastAPI service]
    API --> DB[(PostgreSQL)]
    API --> Files[(Private file storage)]
    API --> Graph[LangGraph chat workflow]
    Graph --> DB
    Graph --> Vectors[(Pinecone vector index)]
    Graph --> Models[OpenAI models]
    DB -->|Queued jobs| Worker[Background worker]
    Worker --> Files
    Worker --> Models
    Worker --> Vectors
    Worker -->|Job status and approved replies| DB
    API --> Email[Resend email delivery]
```

| Layer | Technology | Responsibility |
| --- | --- | --- |
| **Web application** | Next.js App Router, React, TypeScript, Tailwind CSS, CSS Modules, Recharts | Chat, dashboards, forms, charts, and review tools. |
| **Application programming interface (API)** | FastAPI, Pydantic, SQLAlchemy | Request validation, identity, authorization, and application workflows. |
| **Persistent data** | PostgreSQL, Alembic | Accounts, conversations, reviews, source versions, jobs, usage records, and schema migrations. |
| **Knowledge processing** | Python worker, LangChain, OpenAI embeddings, Pinecone | Extract text, split it into passages, create searchable vectors, and update the index. |
| **Chat orchestration** | LangGraph and OpenAI | Classify requests, apply policies, retrieve evidence, generate answers, and validate results. |
| **Identity and mail** | Database-backed sessions, Google OAuth, Resend | Sign-in, verification codes, password recovery, and optional reply notifications. |

### Repository map

| Path | What to look for |
| --- | --- |
| [frontend/app](frontend/app/) | Pages, dashboards, shared chat, session handling, and the API client. |
| [frontend/app/knowledge](frontend/app/knowledge/) | Knowledge management, chatbot configuration, private testing, and question review. |
| [backend/app/routers/endpoint](backend/app/routers/endpoint/) | HTTP routes for accounts, organizations, chat, governance, and knowledge. |
| [backend/app/services](backend/app/services/) | Retrieval, chat decisions, review, permissions, publishing, and background job logic. |
| [backend/app/prompts](backend/app/prompts/) | Instructions used for model classification, drafting, and validation. |
| [backend/app/models](backend/app/models/) and [schemas](backend/app/schemas/) | Database records, request formats, and response definitions. |
| [backend/app/worker.py](backend/app/worker.py) | Worker entry point for knowledge and question-generation jobs. |
| [backend/migrations](backend/migrations/) and [tests](backend/tests/) | Database upgrades and automated verification. |
| [docs](docs/) | Engineering handoffs, historical verification results, screenshots, and workflow diagrams. |

## Local setup

Install **Python 3.13**, **uv**, **Node.js 20.9 or later**, **npm**, and **PostgreSQL**. Use a development database and private storage directory. The worker processes all eligible jobs in its configured database. Live provider calls may incur charges.

### 1. Configure a new environment

Run these PowerShell commands from the repository root. The copy step preserves any existing environment file.

```powershell
Set-Location backend
uv sync
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Edit `backend/.env` using the [environment template](backend/.env.example) and [settings definitions](backend/app/core/config.py). **Keep credentials out of source control and the frontend.**

| Settings | Purpose |
| --- | --- |
| `DATABASE_URL`, `SESSION_SECRET` | PostgreSQL connection and a stable random session secret of at least 32 characters. The migration role needs permission to create the application schema. |
| `FRONTEND_URL`, `API_URL` | Default local origins are `http://localhost:3000` and `http://localhost:8000`. Use the same hostname throughout. |
| `SUPER_ADMIN_EMAIL` | The verified account matching this address receives platform administrator access. No administrator account is seeded. |
| `RESEND_API_KEY`, `EMAIL_FROM` | Configure a verified sender for email codes and notifications. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional Google sign-in. Register the exact local callback `http://localhost:8000/auth/google/callback`. |
| `OPENAI_API_KEY`, `OPENAI_FAQ_MODEL`, `CHAT_MODEL`, `CHAT_COMPLEX_MODEL` | Model access for drafting, reviewing, and answering questions. Empty chat model settings inherit the configured fallback models. |
| `OPENAI_EMBEDDING_MODEL`, `OPENAI_EMBEDDING_DIMENSIONS` | The embedding model and vector dimensions must match the index configuration. |
| `PINECONE_API_KEY`, `PINECONE_INDEX_NAME`, `PINECONE_CLOUD`, `PINECONE_REGION` | Configure the vector index for the intended environment. |
| `KNOWLEDGE_STORAGE` | Persistent private directory shared by the API and worker. Defaults to `backend/.knowledge`. |
| `AI_MODEL_PRICES` | Optional model rates in United States dollars per million tokens for cost estimates. |

The frontend defaults to `http://localhost:8000`. To change it, set `NEXT_PUBLIC_API_URL` in `frontend/.env.local` before starting or building the frontend. Match the backend `API_URL`.

### 2. Prepare the database and vector index

Continue in `backend/`. Check the configured database and Pinecone account before running these commands. The vector command can create an index.

```powershell
uv run alembic upgrade head
uv run alembic check
uv run python -m app.services.vectors
```

### 3. Start all three processes

Open **three terminals**, each starting at the repository root.

| Terminal | Change directory | Run |
| --- | --- | --- |
| **1. API** | `Set-Location backend` | `uv run main.py` |
| **2. Knowledge worker** | `Set-Location backend` | `uv run python -m app.worker` |
| **3. Web application** | `Set-Location frontend` | Run `npm ci` on first setup, then `npm run dev`. |

Open the [application](http://localhost:3000), [registration page](http://localhost:3000/organization/sign-up), or [interactive API documentation](http://localhost:8000/docs).

**Keep the worker running.** The website can load while the worker is stopped, but queued documents and approved answers will remain unindexed. Restart both backend processes after configuration changes.

## Verification

### Automated checks

Run each group from the named directory. For a production frontend build, use `npm start` after the build succeeds.

| Directory | Command | Checks |
| --- | --- | --- |
| `backend/` | `uv run pytest -q` | Authentication, authorization, knowledge processing, conversations, review, and publishing. |
| `backend/` | `uv run ruff check app migrations tests` | Python static analysis. |
| `frontend/` | `npm run lint` | Frontend lint rules. |
| `frontend/` | `npm run build` | Production compilation and TypeScript checks. |

The [PostgreSQL concurrency test](backend/tests/test_chat_postgres.py) is opt-in. In a separate PowerShell terminal configured for an isolated PostgreSQL test database, set `$env:CHAT_TEST_POSTGRES = "1"` and run `uv run pytest -q tests/test_chat_postgres.py` from `backend/`. The default suite uses test doubles for external services.

**Verification history** · The latest local inbox run recorded **127 backend tests passed and one opt-in test skipped**. Frontend lint and production compilation passed. Chromium checks covered 320, 375, 768, and 1440 pixel widths with simulated API responses. The [earlier live verification](docs/V1_FINAL_HANDOFF.md#final-verification) used PostgreSQL, OpenAI, and Pinecone and confirmed cited reuse by a second visitor. The revised inbox and matching logic still need a fresh live-provider run.

### End-to-end acceptance checklist

Use an isolated workspace, a test document, and separate browser profiles for the owner and visitors.

- [ ] Create a chatbot, upload a supported document, and confirm the source reaches **Ready**.
- [ ] Ask a covered question in the playground and inspect the evidence. Confirm the test stays out of the production inbox.
- [ ] Publish the chatbot and ask a question missing from the source through the shared link.
- [ ] Open **Unanswered Questions**, edit the question, improve the wording if needed, and verify the facts.
- [ ] Choose **Save & add to knowledge**. Confirm indexing finishes, the record moves to **Resolved**, and the original visitor receives a reply.
- [ ] In another browser profile, ask the original question, the edited question, and a paraphrase. Inspect the cited source with citations enabled.
- [ ] Send a separate **private reply**. Confirm the second visitor cannot retrieve it and the knowledge count stays unchanged.
- [ ] Verify that a restricted visitor cannot access a protected chatbot and that pausing a published chatbot disables its shared link.

## Remaining work

These are **recommended release checks and operational improvements**. Their priority reflects the effect on visitors and operators.

| Priority | Work remaining | Completion evidence |
| --- | --- | --- |
| **Before release** | Repeat the updated review and retrieval workflow with live providers in staging. | Approved answers are cited across sessions, private replies remain isolated, and failed indexing can be retried without duplicate replies. |
| **Before release** | Verify real email delivery, Google callbacks, and a public embed on the target website. | Verification, recovery, and notification links reach the correct host. The embedded chat works with the target browser’s storage rules. |
| **Before release** | Verify deployment security and recovery. | HTTPS, allowed origins, database grants, persistent private storage, backups, and a restore exercise are documented and checked. |
| **Before scaling** | Coordinate rate limits across processes and load-test chat and indexing together. | Multiple API instances enforce the intended limits under concurrent traffic. |
| **Before scaling** | Monitor worker availability and queue age. Add durable email retries and define log retention. | Operators can detect stuck jobs, recover failed delivery, and apply documented retention periods. |
| **Ongoing** | Expand automated browser coverage and model evaluation. | Repeatable tests cover Chromium, Firefox, Safari or WebKit, mobile layouts, conflicting sources, policy violations, and inaccurate wording suggestions. |

### Troubleshooting

| Symptom | First checks |
| --- | --- |
| **An answer stays in Indexing** | Check the worker, shared database, private storage, embedding credentials, and index dimensions. Retry a failed job after correcting the cause. |
| **The chatbot still cannot answer** | Confirm the source is ready, active, within its validity dates, and included in the chatbot’s retrieval settings. Check the test console for policy or evidence decisions. |
| **A visitor cannot open a link** | Check publication status, visibility, the signed-in account, and approved email access. |
| **A draft was saved but no reply appeared** | Saving a draft sends nothing. Choose a delivery action and confirm it. |
| **Usage appears without a cost** | Check that the API and worker have prices for every model used. Existing usage records retain their original cost information. |

## Further reading

- [Frontend guide](frontend/README.md) and [backend guide](backend/README.md)
- [Knowledge ingestion and storage](docs/PART_1_HANDOFF.md)
- [Frequently asked question generation and review](docs/PART_2_HANDOFF.md)
- [Governed chat and private testing](docs/PART_3A_HANDOFF.md)
- [Published chat, operational limits, and historical verification](docs/V1_FINAL_HANDOFF.md)
- [Query workflow diagram and operator guide](docs/queryagentwored.docx)
