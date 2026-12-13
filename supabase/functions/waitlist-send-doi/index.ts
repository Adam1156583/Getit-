import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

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
    const body = (await req.json()) as { email?: string; lang?: 'en' | 'de' };
    const normalizedEmail = String(body?.email ?? '').trim().toLowerCase();
    const isDe = body?.lang === 'de';

    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      return new Response(JSON.stringify({ processed: true, emailSent: false }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const resendApiKey = Deno.env.get('RESEND_API_KEY') ?? '';
    const publicLandingUrl = (Deno.env.get('PUBLIC_LANDING_URL') ?? 'https://getit.de').replace(/\/+$/, '');

    if (!resendApiKey || !supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ processed: true, emailSent: false }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: row } = await adminClient
      .from('waitlist_signups')
      .select('email, confirmation_token, confirmed_at')
      .eq('email', normalizedEmail)
      .is('confirmed_at', null)
      .maybeSingle();

    if (!row?.confirmation_token) {
      return new Response(JSON.stringify({ processed: true, emailSent: false }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const confirmUrl = `${publicLandingUrl}/?confirm_waitlist=${row.confirmation_token}`;
    const subject = isDe
      ? 'Bitte bestätige deine getit! Beta-Warteliste (§ 7 UWG)'
      : 'Confirm your getit! EU Beta Waitlist spot (§ 7 UWG)';

    const html = isDe
      ? `<p>Hallo,</p><p>bitte bestätige mit einem Klick deine Eintragung auf der getit! Warteliste:</p><p><a href="${confirmUrl}">Wartelisten-Platz bestätigen</a></p><p>Falls du dich nicht eingetragen hast, kannst du diese E-Mail einfach ignorieren.</p>`
      : `<p>Hi,</p><p>please confirm your getit! EU Beta waitlist registration with one click:</p><p><a href="${confirmUrl}">Confirm my waitlist spot</a></p><p>If you did not request this, simply ignore this email.</p>`;

    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: 'getit! Beta <hello@getit.de>',
        to: [row.email],
        subject,
        html,
      }),
    });

    return new Response(
      JSON.stringify({ processed: true, emailSent: resendRes.ok }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch {
    return new Response(JSON.stringify({ processed: true, emailSent: false }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
