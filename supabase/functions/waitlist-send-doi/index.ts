import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const COOLDOWN_MS = 15 * 60 * 1000;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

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

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Supabase configuration missing' }), {
      status: 503,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let body: { email?: string; lang?: 'en' | 'de' };
  try {
    body = (await req.json()) as { email?: string; lang?: 'en' | 'de' };
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON request body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const normalizedEmail = String(body?.email ?? '').trim().toLowerCase();
    const isDe = body?.lang === 'de';

    if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
      return new Response(JSON.stringify({ processed: true }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const resendApiKey = Deno.env.get('RESEND_API_KEY') ?? '';
    const publicLandingUrl = (Deno.env.get('PUBLIC_LANDING_URL') ?? 'https://getit.de').replace(/\/+$/, '');

    if (!resendApiKey) {
      return new Response(JSON.stringify({ processed: true }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: row, error: lookupErr } = await adminClient
      .from('waitlist_signups')
      .select('id, email, confirmation_token, confirmed_at, doi_sent_at')
      .eq('email', normalizedEmail)
      .is('confirmed_at', null)
      .maybeSingle();

    if (lookupErr) {
      console.error('[waitlist-send-doi] lookup error:', lookupErr.message);
      return new Response(JSON.stringify({ processed: true }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!row?.id || !row?.confirmation_token) {
      return new Response(JSON.stringify({ processed: true }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const previousDoiSentAt = row.doi_sent_at ?? null;
    const cutoffIso = new Date(Date.now() - COOLDOWN_MS).toISOString();
    const { data: claimed, error: claimErr } = await adminClient
      .from('waitlist_signups')
      .update({ doi_sent_at: new Date().toISOString() })
      .eq('id', row.id)
      .is('confirmed_at', null)
      .or(`doi_sent_at.is.null,doi_sent_at.lt.${cutoffIso}`)
      .select('email, confirmation_token')
      .maybeSingle();

    if (claimErr) {
      console.error('[waitlist-send-doi] cooldown claim error:', claimErr.message);
      return new Response(JSON.stringify({ processed: true }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!claimed?.confirmation_token) {
      return new Response(JSON.stringify({ processed: true }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const confirmUrl = `${publicLandingUrl}/?confirm_waitlist=${encodeURIComponent(claimed.confirmation_token)}`;
    const subject = isDe
      ? 'Bitte bestätige deine getit! Beta-Warteliste (§ 7 UWG)'
      : 'Confirm your getit! EU Beta Waitlist spot (§ 7 UWG)';

    const html = isDe
      ? `<p>Hallo,</p><p>bitte bestätige mit einem Klick deine Eintragung auf der getit! Warteliste:</p><p><a href="${confirmUrl}">Wartelisten-Platz bestätigen</a></p><p>Falls du dich nicht eingetragen hast, kannst du diese E-Mail einfach ignorieren.</p>`
      : `<p>Hi,</p><p>please confirm your getit! EU Beta waitlist registration with one click:</p><p><a href="${confirmUrl}">Confirm my waitlist spot</a></p><p>If you did not request this, simply ignore this email.</p>`;

    const revertCooldown = async () => {
      const { error: revertErr } = await adminClient
        .from('waitlist_signups')
        .update({ doi_sent_at: previousDoiSentAt })
        .eq('id', row.id);
      if (revertErr) {
        console.error('[waitlist-send-doi] cooldown revert warning:', revertErr.message);
      }
    };

    try {
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: 'getit! Beta <hello@getit.de>',
          to: [claimed.email],
          subject,
          html,
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!resendRes.ok) {
        const errText = await resendRes.text().catch(() => '');
        console.error('[waitlist-send-doi] resend failed:', resendRes.status, errText);
        await revertCooldown();
      }
    } catch (fetchErr) {
      console.error('[waitlist-send-doi] resend network error:', fetchErr);
      await revertCooldown();
    }

    return new Response(JSON.stringify({ processed: true }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('[waitlist-send-doi] unexpected error:', err);
    return new Response(JSON.stringify({ processed: true }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
