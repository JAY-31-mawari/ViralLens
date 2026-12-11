import cors from "cors";
import express, { Request, Response } from "express";
import { query } from "./config/db";
import { env } from "./config/env";
import { errorHandler } from "./middleware/error.middleware";
import authRoutes from "./routes/auth.routes";
import documentRoutes from "./routes/document.routes";

const app = express();

app.use(
  cors({
    origin: env.corsOrigin,
    credentials: true,
  })
);
app.use(express.json());

async function deploymentHealthHandler(_req: Request, res: Response) {
  try {
    await query("SELECT 1");
    res.status(200).json({
      status: "ok",
      service: "virallens-backend",
      message: "ViralLens backend deployment is live",
      environment: env.nodeEnv,
      database: "connected",
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  } catch {
    res.status(503).json({
      status: "error",
      service: "virallens-backend",
      message: "Backend is running but database connection failed",
      environment: env.nodeEnv,
      database: "disconnected",
      timestamp: new Date().toISOString(),
    });
  }
}

app.get("/", deploymentHealthHandler);
app.get("/api/health", deploymentHealthHandler);

app.use("/api/auth", authRoutes);
app.use("/api/documents", documentRoutes);

app.use(errorHandler);

export default app;
