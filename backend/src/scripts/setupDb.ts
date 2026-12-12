import fs from "fs";
import path from "path";
import { pool } from "../config/db";

async function main() {
  const res = await pool.query<{ db: string; now: string }>(
    "SELECT current_database() AS db, NOW() AS now"
  );
  console.log("Database connected:", res.rows[0]);

  const schemaPath = path.resolve(process.cwd(), "sql/schema.sql");
  const sql = fs.readFileSync(schemaPath, "utf8");
  await pool.query(sql);

  const tables = await pool.query<{ table_name: string }>(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name IN ('users', 'documents', 'document_chunks', 'chats', 'chat_messages')
     ORDER BY table_name`
  );

  console.log(
    "Schema setup complete. Tables:",
    tables.rows.map((r) => r.table_name)
  );
  await pool.end();
}

main().catch((err) => {
  console.error("Database connection/setup failed:", err.code || err.message);
  process.exit(1);
});
