import fs from "fs";
import app from "./app";
import { env } from "./config/env";

fs.mkdirSync(env.uploadDir, { recursive: true });

app.listen(env.port, () => {
  console.log(`ViralLens backend running on http://localhost:${env.port}`);
});
