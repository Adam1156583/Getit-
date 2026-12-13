import crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import {
  DEFAULT_PILLAR_TARGETS,
  HabitPillar,
  HealthPermissions,
  PillarTargets,
  SubscriptionTier,
  UserProfile,
} from '@getit/shared';
import { DbClient } from '../db/client';

const TOKEN_TTL_MS = 7 * 24 * 3600 * 1000;
const envSecret = process.env.GETIT_AUTH_SECRET?.trim() ?? '';
if (process.env.NODE_ENV === 'production' && envSecret.length < 32) {
  throw new Error('GETIT_AUTH_SECRET environment variable (>= 32 chars) is required in production.');
}
const TOKEN_SECRET = envSecret || 'getit-dev-eu-secret-2026';

export interface DbUserRow {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  date_of_birth: string;
  age_verified_16_plus: number;
  gdpr_consent_at: string;
  eu_region: string;
  role?: string;
  health_permissions_json: string;
  selected_pillars_json: string;
  pillar_targets_json: string;
  onboarding_completed: number;
  tier: string;
  ad_free: number;
  streak_count: number;
  longest_streak: number;
  streak_freezes_remaining: number;
  last_completed_date: string | null;
  last_freeze_date?: string | null;
  freezes_used_this_month?: number;
  freezes_month?: string | null;
  points_balance: number;
  club_id: string | null;
  created_at: string;
}

export function serializeUser(row: DbUserRow): UserProfile {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    dateOfBirth: row.date_of_birth,
    ageVerified16Plus: row.age_verified_16_plus === 1,
    gdprConsentAt: row.gdpr_consent_at,
    euRegion: row.eu_region,
    healthPermissions: JSON.parse(row.health_permissions_json) as HealthPermissions,
    selectedPillars: JSON.parse(row.selected_pillars_json) as HabitPillar[],
    pillarTargets: {
      ...DEFAULT_PILLAR_TARGETS,
      ...(JSON.parse(row.pillar_targets_json) as Partial<PillarTargets>),
    },
    onboardingCompleted: row.onboarding_completed === 1,
    tier: row.tier as SubscriptionTier,
    adFree: row.ad_free === 1,
    streakCount: Number(row.streak_count),
    longestStreak: Number(row.longest_streak),
    streakFreezesRemaining: Number(row.streak_freezes_remaining),
    lastCompletedDate: row.last_completed_date,
    lastFreezeDate: row.last_freeze_date ?? null,
    pointsBalance: Number(row.points_balance),
    clubId: row.club_id,
    createdAt: row.created_at,
  };
}

export function createToken(userId: string): string {
  const now = Date.now();
  const payload = Buffer.from(
    JSON.stringify({ sub: userId, iat: now, exp: now + TOKEN_TTL_MS }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyToken(token: string): { sub: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (
      typeof parsed.sub === 'string' &&
      parsed.sub.length > 0 &&
      typeof parsed.exp === 'number' &&
      Date.now() < parsed.exp
    ) {
      return { sub: parsed.sub };
    }
    return null;
  } catch {
    return null;
  }
}

export interface AuthenticatedRequest extends Request {
  userId?: string;
  userRole?: string;
}

export function requireAuth(db: DbClient) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing bearer token' });
      return;
    }

    const token = authHeader.slice(7).trim();
    const verified = verifyToken(token);
    if (!verified) {
      res.status(401).json({ error: 'INVALID_TOKEN', message: 'Invalid or expired token' });
      return;
    }

    const user = db.get<{ id: string; role?: string }>('SELECT id, role FROM users WHERE id = ?', [
      verified.sub,
    ]);
    if (!user) {
      res.status(401).json({ error: 'USER_NOT_FOUND', message: 'Account no longer exists' });
      return;
    }

    req.userId = user.id;
    req.userRole = user.role ?? 'user';
    next();
  };
}

export function requirePartnerRole(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (req.userRole !== 'partner' && req.userRole !== 'admin') {
    res.status(403).json({
      error: 'FORBIDDEN_PARTNER_ACCESS',
      message: 'Partner or administrator role required.',
    });
    return;
  }
  next();
}
