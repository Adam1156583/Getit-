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

function extractUuid(primary: unknown, aliases?: unknown): string | null {
  const candidates: string[] = [];
  if (typeof primary === 'string') candidates.push(primary.trim());
  if (Array.isArray(aliases)) {
    for (const item of aliases) {
      if (typeof item === 'string') candidates.push(item.trim());
    }
  }
  return candidates.find((c) => UUID_REGEX.test(c)) ?? null;
}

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
        aliases?: string[];
        transferred_from?: string[];
        transferred_to?: string[];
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

    const eventType = String(body?.event?.type ?? '').trim().toUpperCase();
    if (!eventType) {
      return new Response(JSON.stringify({ error: 'Invalid event payload: missing event.type' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (eventType === 'TEST') {
      return new Response(
        JSON.stringify({ processed: false, eventType, reason: 'ignored_test_event' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const effectiveProductId = String(
      (eventType === 'PRODUCT_CHANGE' ? body?.event?.new_product_id : null) ??
        body?.event?.product_id ??
        ''
    )
      .trim()
      .toLowerCase();
    const eventId =
      typeof body?.event?.id === 'string' && body.event.id.trim() ? body.event.id.trim() : null;
    const eventTimestampMs =
      typeof body?.event?.event_timestamp_ms === 'number' && Number.isFinite(body.event.event_timestamp_ms)
        ? Math.trunc(body.event.event_timestamp_ms)
        : null;

    const grantEvents = new Set(['INITIAL_PURCHASE', 'RENEWAL', 'UNCANCELLATION', 'PRODUCT_CHANGE']);
    const expireEvents = new Set(['EXPIRATION', 'SUBSCRIPTION_PAUSED']);

    if (eventType !== 'TRANSFER' && !grantEvents.has(eventType) && !expireEvents.has(eventType)) {
      return new Response(
        JSON.stringify({ processed: true, eventType, action: 'ignored_informational' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const resolvedGrantTier: 'premium_monthly' | 'premium_yearly' =
      effectiveProductId.includes('year') || effectiveProductId.includes('annual')
        ? 'premium_yearly'
        : 'premium_monthly';

    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    if (eventType === 'TRANSFER') {
      const fromIds = Array.isArray(body?.event?.transferred_from)
        ? body.event.transferred_from.map((id) => String(id ?? '').trim()).filter((id) => UUID_REGEX.test(id))
        : [];
      const toIds = Array.isArray(body?.event?.transferred_to)
        ? body.event.transferred_to.map((id) => String(id ?? '').trim()).filter((id) => UUID_REGEX.test(id))
        : [];

      if (fromIds.length === 0 && toIds.length === 0) {
        return new Response(
          JSON.stringify({ processed: false, eventType, reason: 'ignored_non_uuid_user' }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const results: unknown[] = [];
      for (const uid of fromIds) {
        const eid = `${eventId ?? `TRANSFER:${eventTimestampMs ?? 0}`}:from:${uid}`;
        const { data, error } = await adminClient.rpc('service_process_revenuecat_webhook', {
          p_event_id: eid,
          p_event_type: eventType,
          p_app_user_id: uid,
          p_new_tier: 'free',
          p_event_timestamp_ms: eventTimestampMs,
          p_product_id: effectiveProductId || null,
        });
        if (error) {
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
        results.push(data);
      }
      for (const uid of toIds) {
        const eid = `${eventId ?? `TRANSFER:${eventTimestampMs ?? 0}`}:to:${uid}`;
        const { data, error } = await adminClient.rpc('service_process_revenuecat_webhook', {
          p_event_id: eid,
          p_event_type: eventType,
          p_app_user_id: uid,
          p_new_tier: resolvedGrantTier,
          p_event_timestamp_ms: eventTimestampMs,
          p_product_id: effectiveProductId || null,
        });
        if (error) {
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
        results.push(data);
      }

      return new Response(JSON.stringify({ processed: true, eventType, results }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const appUserId = extractUuid(body?.event?.app_user_id, body?.event?.aliases);
    if (!appUserId) {
      return new Response(
        JSON.stringify({ processed: false, eventType, reason: 'ignored_non_uuid_user' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const nextTier = expireEvents.has(eventType) ? 'free' : resolvedGrantTier;
    const effectiveEventId =
      eventId ?? `${eventType}:${appUserId}:${eventTimestampMs ?? 0}:${effectiveProductId || 'default'}`;

    const { data, error } = await adminClient.rpc('service_process_revenuecat_webhook', {
      p_event_id: effectiveEventId,
      p_event_type: eventType,
      p_app_user_id: appUserId,
      p_new_tier: nextTier,
      p_event_timestamp_ms: eventTimestampMs,
      p_product_id: effectiveProductId || null,
    });

    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Internal error' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});
