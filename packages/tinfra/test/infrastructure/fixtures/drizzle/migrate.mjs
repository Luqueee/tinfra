import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { fileURLToPath } from 'node:url';

const sql = postgres(process.env.DATABASE_URL);
try {
  await migrate(drizzle(sql), {
    migrationsFolder: fileURLToPath(new URL('.', import.meta.url)),
  });
} finally {
  await sql.end();
}
