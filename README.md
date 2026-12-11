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

- **Minimalist Notion-Style Workspace**: White surfaces, crisp `1px` grey borders, Google Gemini-style typography (`Google Sans` / `Plus Jakarta Sans`), left sidebar with **Chatbot**, **Documents**, and **Profile**, upload progress lock to prevent concurrent uploads, and highlighted version badges.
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
│   │   └── schema.sql            # PostgreSQL + pgvector schema (users, documents, document_chunks)
│   ├── src/
│   │   ├── config/               # env.ts, db.ts (IPv4-first pg Pool)
│   │   ├── controllers/          # auth.controller.ts, document.controller.ts
│   │   ├── middleware/           # auth.middleware.ts, upload.middleware.ts, error.middleware.ts
│   │   ├── routes/               # auth.routes.ts, document.routes.ts
│   │   ├── scripts/              # setupDb.ts
│   │   ├── services/             # ai, auth, bm25, chunker, document, parser, rag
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

Initialize the database schema (`users`, `documents`, `document_chunks` + `pgvector`):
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
- `GET /api/auth/me` — Get current user *(Protected)*
- `PATCH /api/auth/me` — Update display name *(Protected)*

### Documents & RAG *(All Protected)*
- `POST /api/documents/upload` — Upload `.pdf`, `.txt`, or `.md` files (`multipart/form-data`), parse, version, chunk, and embed
- `GET /api/documents` — List latest version of user's uploaded documents
- `GET /api/documents/:id/parsed` — Get full parsed pages, tables, headings, and metadata
- `DELETE /api/documents/:id` — Delete document and remove file from `uploads/`
- `POST /api/documents/search` — Hybrid (`pgvector` + BM25 + RRF + reranker) chunk search
- `POST /api/documents/chat` — Grounded RAG chat answer with page/version citations

---

## Deployment Notes

- **Backend (Render)**:
  - Set **Root Directory** to `backend`, **Build Command** to `pnpm install --frozen-lockfile && pnpm run build`, and **Start Command** to `pnpm start`.
  - Use Supabase's **Session pooler** URI (`aws-0-<region>.pooler.supabase.com:5432`) for `DATABASE_URL` (IPv4 compatible).
  - Set `CORS_ORIGIN` to your deployed Vercel frontend URL.
- **Frontend (Vercel)**:
  - Set **Root Directory** to `frontend` and `NEXT_PUBLIC_API_URL` to your deployed Render backend URL.

---

## RAG Evaluation Snapshot

Tested with an 8-question evaluation suite across an 8-page PDF specification (`Zendit_Integration_and_Workflow.pdf`, `v1`, `20` chunks) covering narrative text, tables, cross-currency calculations, workflow states, and negative boundary checks:

- **Expected Page Retrieval Hit Rate**: `100%` (`8/8`)
- **Average Keyword Accuracy**: `96%` (`7/8` at `100%`, `1/8` at `67%`)
- **BM25 Lexical Matches**: `9–20` matches on all `8/8` queries
