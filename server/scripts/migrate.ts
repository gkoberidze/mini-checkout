import "../src/env.js";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runner } from "node-pg-migrate";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

const migrationsDirectory = resolve(
  fileURLToPath(new URL("../../db/migrations", import.meta.url)),
);

await runner({
  databaseUrl,
  dir: migrationsDirectory,
  direction: "up",
  migrationsTable: "pgmigrations",
});
