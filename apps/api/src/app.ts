import express, { Express, NextFunction, Request, Response } from 'express';
import cors from 'cors';
import { EU_STORAGE_REGION } from '@getit/shared';
import { DbClient } from './db/client';
import { createAuthRouter } from './routes/auth';
import { createHabitsRouter } from './routes/habits';
import { createGdprRouter } from './routes/gdpr';
import { createPointsRouter } from './routes/points';
import { createClubsRouter } from './routes/clubs';
import { createRewardsRouter } from './routes/rewards';
import { createPartnerRouter } from './routes/partner';

export function createApp(db: DbClient): Express {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get('/health', (_req, res) => {
    try {
      const dbOk = db.get<{ ok: number }>('SELECT 1 as ok');
      const healthy = dbOk?.ok === 1;
      res.status(healthy ? 200 : 503).json({
        status: healthy ? 'ok' : 'degraded',
        service: 'getit-api',
        region: EU_STORAGE_REGION,
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({
        status: 'degraded',
        service: 'getit-api',
        region: EU_STORAGE_REGION,
        timestamp: new Date().toISOString(),
      });
    }
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/habits', createHabitsRouter(db));
  app.use('/api/points', createPointsRouter(db));
  app.use('/api/clubs', createClubsRouter(db));
  app.use('/api/rewards', createRewardsRouter(db));
  app.use('/api/partner', createPartnerRouter(db));
  app.use('/api/gdpr', createGdprRouter(db));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'INVALID_JSON', message: 'Malformed JSON request body.' });
      return;
    }
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Internal server error.' });
  });

  return app;
}
