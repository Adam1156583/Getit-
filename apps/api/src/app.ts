import express, { Express } from 'express';
import cors from 'cors';
import { EU_STORAGE_REGION } from '@getit/shared';
import { DbClient } from './db/client';

export function createApp(db: DbClient): Express {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get('/health', (_req, res) => {
    const dbOk = db.get<{ ok: number }>('SELECT 1 as ok');
    res.json({
      status: dbOk?.ok === 1 ? 'ok' : 'degraded',
      service: 'getit-api',
      region: EU_STORAGE_REGION,
      timestamp: new Date().toISOString(),
    });
  });

  return app;
}
