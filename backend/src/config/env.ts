import path from "path";
import dotenv from "dotenv";

dotenv.config();

function requireEnv(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function requireEnvList(name: string): string[] {
  const raw = requireEnv(name);
  const items = raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (items.length === 0) {
    throw new Error(`Missing required values in environment variable: ${name}`);
  }
  return items;
}

const googleLlmKeys = requireEnvList("GOOGLE_LLM_KEY");

export const env = {
  port: Number(process.env.PORT ?? 5000),
  nodeEnv: process.env.NODE_ENV ?? "development",
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:3000",
  databaseUrl: requireEnv("DATABASE_URL"),
  jwtSecret: requireEnv("JWT_SECRET"),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "7d",
  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR ?? "uploads"),
  maxFileSizeBytes:
    Number(process.env.MAX_FILE_SIZE_MB ?? 20) * 1024 * 1024,
  googleLlmKey: googleLlmKeys[0],
  googleLlmKeys,
  geminiEmbeddingModel:
    process.env.GEMINI_EMBEDDING_MODEL ?? "gemini-embedding-001",
  geminiRerankModel: process.env.GEMINI_RERANK_MODEL ?? "gemini-3.5-flash-lite",
} as const;
