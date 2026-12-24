import "./env.js";
import { Pool, type PoolClient } from "pg";

const databaseUrl =
  process.env.NODE_ENV === "test"
    ? process.env.TEST_DATABASE_URL
    : process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error(
    process.env.NODE_ENV === "test"
      ? "TEST_DATABASE_URL is required"
      : "DATABASE_URL is required",
  );
}

export const pool = new Pool({ connectionString: databaseUrl });

export async function withTransaction<T>(
  database: Pool,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await database.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const value = await operation(client);
    await client.query("COMMIT");
    transactionStarted = false;
    return value;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          "The transaction failed and could not be rolled back.",
          { cause: rollbackError },
        );
      }
    }
    throw error;
  } finally {
    client.release();
  }
}
