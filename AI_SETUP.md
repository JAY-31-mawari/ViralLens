# AI Setup & Engineering Notes

## 1. My AI Setup

- **Assistant / Editor**: Antigravity
- **Models Used**:
  - **Code & Architecture**: Gemini
  - **Embeddings**: Google AI Studio `gemini-embedding-001` (`768` dimensions)
  - **Reranker & Grounded QA**: Google AI Studio `gemini-3.5-flash-lite`

---

## 2. Prompts I Used

### A. Core Feature Prompts

1. **Frontend Workspace & Auth**:
   ```text
   Build a simple, clean frontend for Document-based chat application.Keep the design minimalistic with white backgrounds and grey borders, similiar to Notion.
   Implement a upload button from where users will upload their documents for the chatbot, along with these create a left sidebar with Documents option which will show the uploaded documents and profile option for the user. Also, develop sign and login page and for sign up take user name, email and password.
   TECH STACK - Next.js, TypeScript, Tailwind CSS
   ```
2. **Backend API & Database**:
   ```text
   Inside Backend folder, implement the backend and right now add signup adn login with bcrypt passwords and JWT authentications. Create protected routes and authentication middleware. Create a local upload folder for documents and also implement apis to list, delete them. Make sure to follow a clean modular architecture and for environment variable use .env.example  so create it.
   TECH STACK - Express.js, Node.js, Typescript, and supabase postgresql
   ```
3. **Document Parser & RAG Pipeline**:

   ```text
   Now implement hybrid approach of vector search for semantic search plus keyword based method for accurate matching and then we will use reranker model to fetch the best output so implement these and for generating embeddings we will use google ai studio for which i had already integrated the value and check the key name from .env.example so implement these functionality also make sure to convert the user query into embeddings for further execution

   now integrated these upload and rag based implementation with frontend upload functionality plus user chatbot request, also make sure that chatbot is not answering from uploaded documents and not from other users workspace

   while giving the responses from chatbot dont show the ** ## marks that is little confusing to the user while reading and wherever version number is mentioned show it in little light greenish background to highlight it

   instead of these postgresql search use bm25 model for better keyword based searching
   ```

### B. Bug Fixes & UX Refinements

```text
  Implement a get entry point through which can configure that deployments are successful

  Now for LLM api key instead of value i want to use array of keys, so that i can use different keys, if one of the keys limit is reached so that it wont hamper the work, and remember by array i means i will use mutiple keys separated by commas init so implement it likewise

  Change the prompt to Answer the user's questions using only the information available in their uploaded documents. Do not use outside knowledge, assumptions, or internet information. If the answer is not found in the documents, politely say that you couldn't find the information. Never make up facts or details. Keep responses clear, concise, friendly, and professional.

  Stream the response from the chat function so that the user doesn't have to wait while the backend fetches the data, so implement it

  now in frontend, whenever one operation is going show the loading sign or stop the user from clicking again, plus on login page show the create button with some background instead of just text

  Show the sources information only where there is a match from the uploaded documents, rather than empty search

  Encountered an error when i try to login in and logout instantly then i can see my previous data instead of blank fields and fresh button instead of loading, so correct these issue
```

### C. Application System Prompts (in `backend/src/services/ai.service.ts`)

- **Grounded Answer Prompt**:
  ```text
  You are ViralLens, a helpful document-based assistant.
  Answer the user's questions using only the information available in their uploaded documents. Do not use outside knowledge, assumptions, or internet information. If the answer is not found in the documents, politely say that you couldn't find the information. Never make up facts or details. Keep responses clear, concise, friendly, and professional.
  If the sources contain tables, preserve key numbers and facts accurately.
  Do NOT mention document names, source citations, page numbers, or version numbers in your answer, as sources and versions are already displayed separately below your response.
  Write in clean, natural plain text. Do NOT use Markdown formatting characters such as **, *, ##, #, or backticks. Use simple line breaks or "• " for lists.
  ```
- **Reranker Prompt**:
  ```text
  You are a precision document reranker for a RAG system.
  Score each candidate chunk from 0.0 to 1.0 based on how directly and completely it answers the user query.
  Consider semantic relevance, exact keyword/entity matches, headings, subheadings, and tables.
  Return ONLY a JSON array of objects with fields: "index", "score", "reason".
  ```

### D. Evaluation & Testing Prompt

```text
i had uploaded these document make a test case based on these document and dont ingest it as it already chunked and stored in vector in database make queryies in test and check the responses from the chat function and give me the output with accuacy data along with question test and answered response
```

---

## 3. One Place the AI Was Wrong (and How I Caught It)

### What Went Wrong

When building the hybrid search keyword branch, the AI initially used PostgreSQL's `websearch_to_tsquery('english', $1)` in `rag.service.ts`. Because `websearch_to_tsquery` joins every non-stopword in a natural-language question with `AND` (`&`), a single chunk had to contain _all_ words from a 15–20 word question to match.

### How I Caught It

When I ran the 8-question evaluation suite against the indexed `Zendit_Integration_and_Workflow.pdf` (`20` chunks), I checked the retrieval breakdown (`stats.vectorMatches` vs. `stats.keywordMatches`) and noticed **`keywordMatches: 0` on 6 out of 8 queries**—meaning my hybrid search had silently fallen back to pure vector search.

### How I Fixed It

I had it replace `websearch_to_tsquery` with an **Okapi BM25** lexical search service (`backend/src/services/bm25.service.ts`, `k1 = 1.5`, `b = 0.75`) with a `2x` boost on `headings` and `subheadings`. When I re-ran the same 8-question test suite, lexical matches jumped from `0` to **`9–20` matches on all 8/8 queries** and average keyword accuracy improved from **88% to 96%** (with a **100%** target-page hit rate).

## 4. Research on Chunking Strategies to Improve Accuracy

```text
i had found out that we can improve data fetching accuracy while embeddings the documents with methods like embeddings based chunking or LLM based chunking and they have their tradeoffs like costing more time or tokens for processing which can be heavy on the server, so make a comparison with these methods and suggest the best way to implement these.
```

### Comparison of Chunking Methods

| Method | How It Works | Accuracy / Quality | Speed & Server Cost | Token / API Cost |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | |
| **Structure-Aware + Contextual Chunking** _(Chosen & Implemented)_ | Splits at headings/subheadings, preserves tables, snaps overlap to sentence boundaries, and embeds active heading context | **High** for structured specs, Markdown, and PDFs with tables/headings | Fast (`< 10 ms`, local CPU only) | **0** extra tokens |
| **Embedding-Based (Semantic) Chunking** | Embeds every sentence (or sliding window) and splits where cosine similarity drops | High for long, unformatted walls of prose without headings | Slow (`1–5s+` per doc, many embedding calls) | **Medium–High** (hits Free Tier RPM quickly) |
| **LLM-Based (Proposition) Chunking** | Prompts an LLM to rewrite/split text into self-contained facts | Highest for messy/conversational transcripts | Very slow (`5–30s+` per doc, heavy rate-limit risk) | **Very High** (full doc input + output tokens) |
