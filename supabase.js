const SUPABASE_URL = 'https://gyhmqqqrayuvprwqtzix.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_NQEGE_SY3jBbL8XBQn9sAQ_lQVA8lt4';

/**
 * Submit a license order request into public.license_orders via Supabase Data API.
 * Uses the public publishable key; RLS permits INSERT only for pending orders.
 */
export async function submitLicenseOrder(order) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/license_orders`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal'
    },
    body: JSON.stringify({
      product_id: order.productId,
      product_name: order.productName,
      price_label: order.priceLabel,
      currency: order.currency,
      buyer_name: order.buyerName,
      buyer_contact: order.buyerContact,
      lang: order.lang,
      status: 'pending'
    })
  });

  if (!response.ok) {
    let errorDetail = `HTTP ${response.status}`;
    try {
      const errBody = await response.json();
      if (errBody?.message) errorDetail = errBody.message;
    } catch {
      // Ignore JSON parse errors on empty error bodies
    }
    throw new Error(errorDetail);
  }

  await response.text().catch(() => '');
}
