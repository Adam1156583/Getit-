import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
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
    if (!webhookSecret) {
      return new Response(JSON.stringify({ error: 'Webhook secret not configured' }), {
        status: 503,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
    if (!token || !constantTimeEqual(token, webhookSecret)) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = (await req.json()) as {
      event?: {
        type?: string;
        app_user_id?: string;
        product_id?: string;
      };
    };

    const eventType = String(body?.event?.type ?? '').toUpperCase();
    const appUserId = String(body?.event?.app_user_id ?? '').trim();
    const productId = String(body?.event?.product_id ?? '').toLowerCase();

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

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const { data: profile, error: fetchErr } = await adminClient
      .from('profiles')
      .select('id, tier, streak_freezes_remaining')
      .eq('id', appUserId)
      .single();

    if (fetchErr || !profile) {
      return new Response(JSON.stringify({ error: 'User profile not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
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
        productId.includes('year') || productId.includes('annual')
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
