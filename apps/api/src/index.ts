import { DbClient } from './db/client';
import { seedDatabase } from './db/seed';
import { createApp } from './app';

const PORT = Number(process.env.PORT ?? 4000);

async function main() {
  const db = await DbClient.create();
  seedDatabase(db);

  const app = createApp(db);
  app.listen(PORT, () => {
    console.log(`getit! API listening on http://localhost:${PORT} (EU region: eu-central-1)`);
  });
}

main().catch((err) => {
  console.error('Failed to start getit! API:', err);
  process.exit(1);
});
