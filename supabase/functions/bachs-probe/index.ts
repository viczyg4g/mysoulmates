import { createClient } from "npm:@supabase/supabase-js@2";

/**
 * TEMPORARY diagnostic: reads the Bachs webhook configuration and delivery
 * history with the project's own API key. Deleted right after use.
 */
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  const key = Deno.env.get("BACHS_API_KEY");
  const base = (Deno.env.get("BACHS_API_BASE") || "").replace(/\/+$/, "");
  if (!key || !base) return json({ error: "missing config" }, 500);

  const url = new URL(req.url);
  const action = url.searchParams.get("action") || "endpoints";
  const id = url.searchParams.get("id") || "";
  const ref = url.searchParams.get("ref") || "";

  let path = "";
  if (action === "endpoints") path = "/v1/webhooks/endpoints?limit=50";
  else if (action === "events") path = `/v1/webhooks/endpoints/${encodeURIComponent(id)}/events?limit=50`;
  else if (action === "metrics") path = `/v1/webhooks/endpoints/${encodeURIComponent(id)}/metrics`;
  else if (action === "all-events") path = "/v1/webhooks/events?limit=50";
  else if (action === "checkout") path = `/v1/checkout-sessions/${encodeURIComponent(id)}`;
  else if (action === "payments") {
    const limit = url.searchParams.get("limit") || "100";
    const offset = url.searchParams.get("offset") || "0";
    path = `/v1/payments?limit=${limit}&offset=${offset}${ref ? `&reference=${encodeURIComponent(ref)}` : ""}`;
  }
  else return json({ error: "unknown action" }, 400);

  try {
    const res = await fetch(`${base}${path}`, {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
    });
    const text = await res.text();

    // Payments: return only the fields the reconciliation needs, so a page of
    // 100 still fits in one response.
    if (action === "payments" && res.ok) {
      try {
        const parsed = JSON.parse(text);
        const items = (parsed.items || []).map((p: any) => ({
          reference: p.reference,
          id: p.id,
          status: p.status,
          substatus: p.substatus,
          amount: p.amount,
          amount_paid: p.amount_paid,
          currency: p.currency,
          customer_name: p.customer_name,
          customer_email: p.customer_email,
          transaction_date: p.transaction_date,
          completed_at: p.completed_at,
        }));
        return json({ items, pagination: parsed.pagination || null });
      } catch {
        // fall through to the raw body
      }
    }

    return new Response(text.slice(0, 20000), {
      status: res.status,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return json({ error: String(err?.message || err) }, 500);
  }
});

// keep the import used so the bundler does not complain about an unused import
void createClient;
