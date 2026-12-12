# ViralLens — Document-Based RAG Chat Application

ViralLens is a full-stack, document-based chat application built with a minimalist Notion-inspired UI and a hybrid Retrieval-Augmented Generation (RAG) backend. Users can sign up, upload PDF, plain text, and Markdown documents, and chat with a single unified assistant grounded strictly in the latest versions of their own workspace documents.

---

## Architecture

```mermaid
flowchart LR
    U[Next.js Frontend] -->|JWT + FormData / JSON| B[Express.js API]
    B -->|Auth + Metadata + Vectors| DB[(Supabase PostgreSQL + pgvector)]
    B -->|Local File Storage| FS[(backend/uploads)]
    B -->|Parse PDF / TXT / MD| P[Parser: Text, Pages, Tables, Headings]
    P --> C[Chunker]
    C -->|768-d Embeddings| AI[Google AI Studio]
    Q[User Query] -->|Query Embedding| VS[pgvector Cosine Search]
    Q -->|Tokens + Heading Boost| BM[Okapi BM25 Lexical Search]
    VS --> RRF[Reciprocal Rank Fusion]
    BM --> RRF
    RRF --> RR[Gemini Reranker]
    RR --> ANS[Grounded Answer + Sources]
```

---

## Tech Stack

- **Frontend**: Next.js (App Router), React, TypeScript, Tailwind CSS, Lucide Icons
- **Backend**: Node.js, Express.js, TypeScript, Multer, `bcryptjs`, `jsonwebtoken`, `pdfjs-dist`
- **Database**: Supabase PostgreSQL with `pgvector` (HNSW cosine index)
- **AI / Embeddings / Reranking**: Google AI Studio (`gemini-embedding-001` at 768 dimensions, `gemini-3.5-flash-lite` for reranking and grounded answer generation)

---

## Key Features

- **Minimalist Notion-Style Workspace**: White surfaces, crisp `1px` grey borders, Google Gemini-style typography (`Google Sans` / `Plus Jakarta Sans`), left sidebar with **New chat**, **Documents**, **Chats** (switch & delete), and **Profile**, loading locks across async operations, highlighted version badges, and a clickable **Source Preview** drawer for inspecting retrieved chunks and scores.
- **Persistent Multi-Chat History**: Conversations and messages (with matched sources) are saved in PostgreSQL (`chats` and `chat_messages`) per user, syncing across reloads and devices.
- **Authentication & Protected Routes**: Email/password signup and login using `bcryptjs` password hashing and JWT bearer tokens (`authenticateToken` middleware).
- **Document Parsing (`.pdf`, `.txt`, `.md`)**:
  - Extracts normalized text, 1-based page numbers, `headings`, and `subheadings` for vector search.
  - Reconstructs tabular layouts from PDF `(x, y)` coordinates and aligned text/Markdown tables into Markdown table format.
  - Handles empty files (`400`), corrupt/binary files (`422`), and flags scanned image-only PDFs (`isScanned: true` with warnings).
- **Document Versioning**: Re-uploading a file with the same name atomically increments `version` and marks prior versions `is_latest = FALSE` so queries only search the latest version.
- **Hybrid Search + Reranking**: Combines `pgvector` semantic similarity search and Okapi BM25 lexical search (`k1 = 1.5`, `b = 0.75`) using Reciprocal Rank Fusion (RRF), followed by a Gemini reranker.
- **Strict Workspace Isolation**: All vector, BM25, and document queries filter by `user_id` from the verified JWT and `is_latest = TRUE`. The chatbot refuses to answer from outside knowledge when no relevant document chunks exist.
- **API Key Rotation**: `GOOGLE_LLM_KEY` supports comma-separated keys (`key1,key2,...`) with round-robin rotation and automatic failover on rate/quota errors.

---

## Project Structure

```text
ViralLens/
├── backend/
│   ├── sql/
│   │   └── schema.sql            # PostgreSQL + pgvector schema (users, documents, document_chunks, chats, chat_messages)
│   ├── src/
│   │   ├── config/               # env.ts, db.ts (IPv4-first pg Pool)
│   │   ├── controllers/          # auth.controller.ts, document.controller.ts
│   │   ├── middleware/           # auth.middleware.ts, upload.middleware.ts, error.middleware.ts
│   │   ├── routes/               # auth.routes.ts, document.routes.ts
│   │   ├── scripts/              # setupDb.ts
│   │   ├── services/             # ai, auth, bm25, chatHistory, chunker, document, parser, rag
│   │   ├── app.ts
│   │   └── server.ts
│   ├── uploads/                  # Local document storage (.gitkeep)
│   ├── .env.example
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── app/                  # /, /login, /signup
│   │   ├── components/           # ChatWorkspace.tsx, Sidebar.tsx, ProfileModal.tsx
│   │   ├── context/              # AuthContext.tsx
│   │   ├── lib/                  # api.ts, docChat.ts, storage.ts
│   │   └── types/
│   ├── .env.example
│   └── package.json
└── .gitignore
```

---

## Local Setup

### 1. Backend Setup

```bash
cd backend
pnpm install
cp .env.example .env
```

Configure `backend/.env`:

- `DATABASE_URL`: Supabase PostgreSQL connection string
- `JWT_SECRET`: Long random secret key
- `GOOGLE_LLM_KEY`: One or more comma-separated Google AI Studio API keys
- `CORS_ORIGIN`: `http://localhost:3000`

Initialize the database schema (`users`, `documents`, `document_chunks`, `chats`, `chat_messages` + `pgvector`):

```bash
pnpm run db:setup
```

Start the backend server:

```bash
pnpm run dev
```

The API runs on `http://localhost:5000`. Verify with `GET http://localhost:5000/api/health`.

### 2. Frontend Setup

```bash
cd frontend
pnpm install
cp .env.example .env.local
```

Ensure `frontend/.env.local` has:

```env
NEXT_PUBLIC_API_URL=http://localhost:5000
```

Start the frontend server:

```bash
pnpm run dev
```

Open `http://localhost:3000` in your browser.

---

## API Endpoints

### Health

- `GET /` — Deployment and database connectivity check
- `GET /api/health` — Health check (`status`, `database`, `uptimeSeconds`, `timestamp`)

### Authentication

- `POST /api/auth/signup` — Create account (`{ name, email, password }`)
- `POST /api/auth/login` — Authenticate and receive JWT (`{ email, password }`)
- `GET /api/auth/me` — Get current user _(Protected)_
- `PATCH /api/auth/me` — Update display name _(Protected)_

### Documents & RAG _(All Protected)_

- `POST /api/documents/upload` — Upload `.pdf`, `.txt`, or `.md` files (`multipart/form-data`), parse, version, chunk, and embed
- `GET /api/documents` — List latest version of user's uploaded documents
- `GET /api/documents/:id/parsed` — Get full parsed pages, tables, headings, and metadata
- `DELETE /api/documents/:id` — Delete document and remove file from `uploads/`
- `POST /api/documents/search` — Hybrid (`pgvector` + BM25 + RRF + reranker) chunk search
- `POST /api/documents/chat` — Grounded RAG chat answer with page/version citations
- `POST /api/documents/chat/stream` — Server-Sent Events (SSE) streaming RAG chat endpoint (`chat`, `status`, `sources`, `token`, `done`)
- `GET /api/documents/chats` — List saved chats for the authenticated user
- `POST /api/documents/chats` — Create a new chat
- `GET /api/documents/chats/:chatId/messages` — Get messages and sources for a specific chat
- `DELETE /api/documents/chats/:chatId` — Delete a chat and its messages
- `GET /api/documents/chat/history` — Get all chat messages for the authenticated user
- `DELETE /api/documents/chat/history` — Clear all chat history for the authenticated user

---

## Deployment Notes

- **Backend **:
  - Set **Root Directory** to `backend`, **Build Command** to `pnpm install --frozen-lockfile && pnpm run build`, and **Start Command** to `pnpm start`.
  - Use Supabase's **Session pooler** URI (`aws-0-<region>.pooler.supabase.com:5432`) for `DATABASE_URL` (IPv4 compatible).
  - Set `CORS_ORIGIN` to frontend URL.
- **Frontend **:
  - Set **Root Directory** to `frontend` and `NEXT_PUBLIC_API_URL` to backend URL.

---

## RAG Evaluation Snapshot

Tested with an 8-question evaluation suite across an 8-page PDF specification (`Zendit_Integration_and_Workflow.pdf`, `v1`, `20` chunks) covering narrative text, tables, cross-currency calculations, workflow states, and negative boundary checks:

- **Expected Page Retrieval Hit Rate**: `100%` (`8/8`)
- **Average Keyword Accuracy**: `96%` (`7/8` at `100%`, `1/8` at `67%`)
- **BM25 Lexical Matches**: `9–20` matches on all `8/8` queries

---

## Decisions & Trade-offs

1. **PostgreSQL + `pgvector` + In-Process Okapi BM25 vs. Separate Vector DB / Elasticsearch**
   - **Decision**: Stored document metadata, `vector(768)` embeddings, and chunks in a single Supabase PostgreSQL database, and implemented Okapi BM25 (`k1 = 1.5`, `b = 0.75`) in TypeScript (`bm25.service.ts`) fused with `pgvector` via Reciprocal Rank Fusion (RRF).
   - **Trade-off**: Zero extra infrastructure to provision or sync, and BM25 avoids PostgreSQL `websearch_to_tsquery`'s strict `AND` behavior on long natural-language questions. However, fetching a user's chunks into memory for BM25 will not scale indefinitely to tens of thousands of chunks per user without moving to a dedicated lexical index (e.g., ParadeDB/Elasticsearch).

2. **`pdfjs-dist` Coordinate Table Reconstruction vs. Vision/OCR Pipeline**
   - **Decision**: Used `pdfjs-dist` to extract `(x, y)` coordinates and font sizes per page, reconstructing multi-column tables into Markdown tables and inferring `headings`/`subheadings`.
   - **Trade-off**: Fast, deterministic, and free of external OCR API costs for digital PDFs, while keeping page numbers exact for RAG citations. The trade-off is that complex nested/merged-cell tables or scanned image-only PDFs cannot be extracted without OCR.

3. **LLM Reranking (with RRF Fallback) vs. Dedicated Cross-Encoder Service**
   - **Decision**: Used Gemini (`gemini-3.5-flash-lite`) as a JSON-scoring reranker over the top 12 RRF candidates, falling back to RRF rank order on rate-limit or transient errors.
   - **Trade-off**: Avoids hosting a Python/ONNX cross-encoder service while still boosting precision on multi-page specs. Adds one extra LLM call per query and ~1–2s of latency before streaming begins.

4. **Unified Document Scope + Persistent Multi-Chat Threads (`chats` + `is_latest`) vs. Per-Document Chat Tabs**
   - **Decision**: Users can create, switch, and delete multiple chat threads in the sidebar, while every chat queries all latest (`is_latest = TRUE`) documents in their workspace—retiring older document versions automatically on re-upload.
   - **Trade-off**: Keeps conversations organized without forcing users to manually re-attach files per chat, at the cost of not supporting side-by-side comparisons between `v1` and `v2` in chat.

5. **SSE Streaming via `POST` (`fetch` + `ReadableStream`) & Comma-Separated API Key Rotation**
   - **Decision**: Streamed status, sources, and tokens over `POST /api/documents/chat/stream` so JWT headers and JSON bodies work without exposing tokens in query strings, and added round-robin + failover rotation across comma-separated `GOOGLE_LLM_KEY` values.
   - **Trade-off**: Improves perceived latency and resilience against Free Tier rate limits, though a failure mid-stream cannot seamlessly switch keys once tokens have already been flushed to the client.

---

## What We Chose Not to Build (and Why)

- **OCR for Scanned PDFs**: Scanned/image-only PDFs are detected (`isScanned: true`) and flagged with a warning rather than silently indexed with garbage or sent through a slow/costly OCR pipeline, keeping upload latency predictable for digital documents.
- **Separate Object Storage (S3 / Supabase Storage)**: Files are stored in `backend/uploads/` while parsed chunks, embeddings, and chat history live in PostgreSQL. This keeps setup simple with zero extra cloud bucket credentials, though it assumes a persistent disk for raw file downloads in production.
- **OAuth / Refresh Token Rotation / Admin Panel**: Implemented stateless JWT + `bcryptjs` email/password auth with protected routes, deferring OAuth providers and multi-role admin controls as out of scope for the core document-chat workflow.

---

## Biggest Risks in This Product

1. **Ephemeral Local File Storage on Free Cloud Hosts (Render)**: Local files in `backend/uploads/` are wiped when a free Render container sleeps or redeploys. While `users`, `documents` metadata, and `document_chunks` vectors remain safe in Supabase PostgreSQL, `GET /api/documents` currently reads raw file previews from disk if needed—so moving raw files to Supabase Storage/S3 or storing parsed text in PostgreSQL is the #1 production hardening step.
2. **LLM Rate Limits & Latency Spikes**: Free-tier Gemini keys have strict RPM/TPM caps. Even with multi-key rotation, concurrent uploads or heavy chat traffic can hit `429` limits or cause reranker fallbacks.
3. **In-Memory BM25 Scaling**: Loading all `document_chunks` for a user to compute BM25 works cleanly for dozens of documents, but will become a memory/latency bottleneck if a single workspace grows to thousands of large PDFs.
4. **Prompt Injection Inside Uploaded Documents**: Because retrieved document chunks are injected into the LLM prompt, a maliciously crafted PDF could attempt to override instructions. Strict system framing and grounding checks mitigate this, but untrusted multi-tenant documents remain a security consideration.
5. **Scanned PDFs & Complex Tables**: Image-only PDFs require an OCR step before they become searchable, and complex PDFs with multi-line wrapped table cells may still split rows imperfectly.
