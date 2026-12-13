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
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: 'Supabase configuration missing' }), {
        status: 503,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: authData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !authData?.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { error: deleteErr } = await adminClient.auth.admin.deleteUser(authData.user.id);
    if (deleteErr) {
      return new Response(JSON.stringify({ error: deleteErr.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Fallback cleanup if no profile trigger ran or orphan rows existed
    if (authData.user.email) {
      const normalizedEmail = authData.user.email.trim().toLowerCase();
      const { error: waitlistErr } = await adminClient
        .from('waitlist_signups')
        .delete()
        .eq('email', normalizedEmail);
      if (waitlistErr) {
        console.error('[gdpr-delete-account] waitlist cleanup warning:', waitlistErr.message);
      }

      const { error: b2bErr } = await adminClient
        .from('b2b_inquiries')
        .delete()
        .eq('contact_email', normalizedEmail);
      if (b2bErr) {
        console.error('[gdpr-delete-account] b2b_inquiries cleanup warning:', b2bErr.message);
      }
    }

    const { error: rcErr } = await adminClient
      .from('revenuecat_webhook_events')
      .update({ app_user_id: null })
      .eq('app_user_id', authData.user.id);
    if (rcErr) {
      console.error('[gdpr-delete-account] revenuecat_webhook_events cleanup warning:', rcErr.message);
    }

    return new Response(
      JSON.stringify({
        deleted: true,
        gdprArticle: 'Art. 17 GDPR Right to Erasure completed',
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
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
