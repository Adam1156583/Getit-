import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const ab = new Uint8Array(ha);
  const bb = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const webhookSecret = Deno.env.get('REVENUECAT_WEBHOOK_SECRET') ?? '';
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    if (!webhookSecret || !supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: 'Webhook or Supabase configuration missing' }), {
        status: 503,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
    if (!token || !(await constantTimeEqual(token, webhookSecret))) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    let body: {
      event?: {
        id?: string;
        type?: string;
        app_user_id?: string;
        product_id?: string;
        new_product_id?: string;
        event_timestamp_ms?: number;
      };
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid JSON request body' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const eventType = String(body?.event?.type ?? '').toUpperCase();
    const appUserId = String(body?.event?.app_user_id ?? '').trim();
    const effectiveProductId = String(
      (eventType === 'PRODUCT_CHANGE' ? body?.event?.new_product_id : null) ??
        body?.event?.product_id ??
        ''
    ).toLowerCase();
    const eventId = typeof body?.event?.id === 'string' && body.event.id.trim() ? body.event.id.trim() : null;
    const eventTimestampMs =
      typeof body?.event?.event_timestamp_ms === 'number' && Number.isFinite(body.event.event_timestamp_ms)
        ? Math.trunc(body.event.event_timestamp_ms)
        : null;

    if (!eventType || !UUID_REGEX.test(appUserId)) {
      return new Response(JSON.stringify({ error: 'Invalid event payload or app_user_id' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const grantEvents = new Set(['INITIAL_PURCHASE', 'RENEWAL', 'UNCANCELLATION', 'PRODUCT_CHANGE']);
    const expireEvents = new Set(['EXPIRATION']);

    if (!grantEvents.has(eventType) && !expireEvents.has(eventType)) {
      return new Response(
        JSON.stringify({ processed: true, eventType, action: 'ignored_informational' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const { data: profile, error: fetchErr } = await adminClient
      .from('profiles')
      .select('id, tier, streak_freezes_remaining, last_subscription_event_at_ms')
      .eq('id', appUserId)
      .maybeSingle();

    if (fetchErr) {
      return new Response(JSON.stringify({ error: fetchErr.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!profile) {
      return new Response(
        JSON.stringify({ processed: false, reason: 'profile_not_found' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (eventId) {
      const { error: idempErr } = await adminClient.from('revenuecat_webhook_events').insert({
        event_id: eventId,
        app_user_id: appUserId,
        event_type: eventType,
        event_timestamp_ms: eventTimestampMs,
      });
      if (idempErr) {
        if (idempErr.code === '23505') {
          return new Response(
            JSON.stringify({ processed: false, reason: 'duplicate_event' }),
            { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ error: idempErr.message }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    const prevTs = Number(profile.last_subscription_event_at_ms ?? 0);
    if (eventTimestampMs !== null && prevTs > 0 && eventTimestampMs < prevTs) {
      return new Response(
        JSON.stringify({ processed: false, reason: 'stale_event' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    let nextTier: 'free' | 'premium_monthly' | 'premium_yearly';
    let nextAdFree: boolean;
    let nextFreezes: number;

    if (expireEvents.has(eventType)) {
      nextTier = 'free';
      nextAdFree = false;
      nextFreezes = Math.min(Number(profile.streak_freezes_remaining ?? 1), 1);
    } else {
      nextTier =
        effectiveProductId.includes('year') || effectiveProductId.includes('annual')
          ? 'premium_yearly'
          : 'premium_monthly';
      nextAdFree = true;
      nextFreezes =
        profile.tier === 'free' || eventType === 'INITIAL_PURCHASE' || eventType === 'RENEWAL'
          ? Math.max(Number(profile.streak_freezes_remaining ?? 0), 3)
          : Number(profile.streak_freezes_remaining ?? 3);
    }

    const { error: updateErr } = await adminClient
      .from('profiles')
      .update({
        tier: nextTier,
        ad_free: nextAdFree,
        streak_freezes_remaining: nextFreezes,
        last_subscription_event_at_ms: Math.max(prevTs, eventTimestampMs ?? 0),
      })
      .eq('id', appUserId);

    if (updateErr) {
      return new Response(JSON.stringify({ error: updateErr.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(
      JSON.stringify({ processed: true, eventType, tier: nextTier, adFree: nextAdFree }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Internal error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
