// Tienda de HolaTap (www.holatap.com.mx): crea el pedido y la sesión de Stripe Checkout.
//
//   POST { items: CartItem[], context?: { page, referrer, utm } }
//        → { orderId, orderNumber, checkoutUrl, uploads: [{ position, signedUrl, path }] }
//        El navegador sube cada logo a su URL firmada y después redirige a checkoutUrl.
//
//   GET  ?session_id=cs_…
//        → { orderNumber, status: 'paid' | 'pending' | 'open' | 'expired', name }
//        Para la página de compra exitosa (distingue pago con tarjeta de ficha OXXO pendiente).
//
// Todo lo que escribe lleva platform = 'holatap'. Los precios viven SOLO aquí (CATALOG):
// el navegador manda producto y cantidad, nunca el precio.
// Secretos: HOLATAP_STRIPE_SECRET_KEY. Se publica con --no-verify-jwt (la llave publicable
// del sitio no es un JWT); la función valida todo lo que recibe.

import Stripe from 'npm:stripe@17.7.0';
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const PLATFORM = 'holatap';
const SITE = (Deno.env.get('HOLATAP_SITE_URL') || 'https://www.holatap.com.mx').replace(/\/$/, '');
const FILES_BUCKET = 'order-files';
const MAX_FILE_BYTES = 10 * 1024 * 1024;

const stripe = new Stripe(Deno.env.get('HOLATAP_STRIPE_SECRET_KEY') ?? '', {
  apiVersion: '2025-02-24.acacia',
  httpClient: Stripe.createFetchHttpClient(),
});

const supabase = createClient(
  Deno.env.get('SUPABASE_URL') ?? '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  { auth: { persistSession: false } },
);

/* ---------- Catálogo (precios por pieza en MXN e IDs de Stripe) ---------- */

type ProductId = 'pvc' | 'metal' | 'google';
interface Tier { min: number; price: number; stripePriceId: string; label: string }
interface Product { id: ProductId; name: string; stripeProductId: string; max: number; compareAt: number; tiers: Tier[] }

// El precio por pieza depende del TOTAL de piezas de ese producto en el pedido.
// Tiers de mayor a menor cantidad mínima.
export const CATALOG: Record<ProductId, Product> = {
  pvc: {
    id: 'pvc',
    name: 'Tarjeta de presentación digital NFC en PVC',
    stripeProductId: 'prod_VsmysJAB2s7UNb',
    compareAt: 1149, // precio regular por pieza (se muestra tachado)
    max: 999, // tope técnico por pedido; equipos grandes también pueden pedir cotización
    tiers: [
      { min: 5, price: 549, stripePriceId: 'price_1Ur1RDBJOaE1s33QTYXoF2Sc', label: '5_o_mas' },
      { min: 2, price: 649, stripePriceId: 'price_1Ur1RDBJOaE1s33QnWatkPVK', label: '2_a_4' },
      { min: 1, price: 799, stripePriceId: 'price_1Ur1OPBJOaE1s33QkzywM4aK', label: '1' },
    ],
  },
  metal: {
    id: 'metal',
    name: 'Tarjeta de presentación digital NFC metálica',
    stripeProductId: 'prod_VsmzCYw51RVjcZ',
    compareAt: 1599,
    max: 999,
    tiers: [
      { min: 5, price: 749, stripePriceId: 'price_1Ur1TqBJOaE1s33Qxpm6diHl', label: '5_o_mas' },
      { min: 2, price: 849, stripePriceId: 'price_1Ur1TqBJOaE1s33QBiXFn4U1', label: '2_a_4' },
      { min: 1, price: 1099, stripePriceId: 'price_1Ur1P5BJOaE1s33Q0AgXDfCK', label: '1' },
    ],
  },
  google: {
    id: 'google',
    name: 'Tarjeta NFC para reseñas de Google',
    stripeProductId: 'prod_Vsmz55tvVqvNPj',
    compareAt: 899,
    max: 999,
    tiers: [
      { min: 10, price: 200, stripePriceId: 'price_1Ur1UbBJOaE1s33QT8bJIf4j', label: '10_o_mas' },
      { min: 5, price: 260, stripePriceId: 'price_1Ur1UbBJOaE1s33QIi9w15Ua', label: '5_a_9' },
      { min: 2, price: 374, stripePriceId: 'price_1Ur1UbBJOaE1s33QaZNsf0Q5', label: '2_a_4' },
      { min: 1, price: 549, stripePriceId: 'price_1Ur1PqBJOaE1s33QKVuniz2Y', label: '1' },
    ],
  },
};

const tierFor = (product: Product, totalQty: number) => product.tiers.find((tier) => totalQty >= tier.min)!;

/* ---------- Utilidades ---------- */

const allowedOrigins = new Set([
  SITE,
  'https://www.holatap.com.mx',
  'https://holatap.com.mx',
  ...(Deno.env.get('HOLATAP_ALLOWED_ORIGINS') || '').split(',').map((o) => o.trim()).filter(Boolean),
]);

const corsHeaders = (request: Request): Record<string, string> => {
  const origin = request.headers.get('origin') || '';
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return {
    'Access-Control-Allow-Origin': allowedOrigins.has(origin) || local ? origin : SITE,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    Vary: 'Origin',
  };
};

const json = (request: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders(request), 'Content-Type': 'application/json' },
});

class CheckoutError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

const isInt = (value: unknown, min: number, max: number): value is number => (
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max
);
const cleanText = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const safeFileName = (name: string) => (
  name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-').slice(-120) || 'archivo'
);
const validUrl = (value: unknown) => {
  if (typeof value !== 'string' || value.length > 500 || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
};
const cents = (pesos: number) => Math.round(pesos * 100);

/* ---------- Validación del carrito ---------- */

interface IncomingItem {
  product?: unknown;
  qty?: unknown;
  file?: { name?: unknown; size?: unknown; type?: unknown } | null;
  reviewLink?: unknown;
  notes?: unknown;
}

interface PreparedItem {
  position: number;
  product: Product;
  tier: Tier;
  quantity: number;
  lineTotal: number;
  file: { name: string; size: number; type: string } | null;
  reviewLink: string | null;
  notes: string;
}

const prepareItems = (rawItems: unknown): PreparedItem[] => {
  if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 20) {
    throw new CheckoutError('INVALID_CART', 'Tu carrito está vacío o tiene demasiados productos.');
  }
  const items = rawItems as IncomingItem[];

  const totals: Record<ProductId, number> = { pvc: 0, metal: 0, google: 0 };
  for (const raw of items) {
    if (typeof raw?.product !== 'string' || !(raw.product in CATALOG)) {
      throw new CheckoutError('INVALID_PRODUCT', 'Uno de los productos ya no está disponible. Vuelve a agregarlo.');
    }
    const product = CATALOG[raw.product as ProductId];
    if (!isInt(raw.qty, 1, product.max)) throw new CheckoutError('INVALID_QTY', 'Revisa las cantidades de tu carrito.');
    totals[product.id] += raw.qty;
  }
  for (const id of Object.keys(totals) as ProductId[]) {
    if (totals[id] > CATALOG[id].max) {
      throw new CheckoutError(
        'TEAM_QUOTE',
        `Para más de ${CATALOG[id].max} piezas de ${CATALOG[id].name.toLowerCase()} te hacemos una cotización especial.`,
      );
    }
  }

  return items.map((raw, index) => {
    const product = CATALOG[raw.product as ProductId];
    const quantity = raw.qty as number;
    const tier = tierFor(product, totals[product.id]);

    let file: PreparedItem['file'] = null;
    if (product.id !== 'google' && raw.file && typeof raw.file === 'object') {
      const name = cleanText(raw.file.name, 200);
      const size = Number(raw.file.size);
      if (name && Number.isFinite(size) && size > 0) {
        if (size > MAX_FILE_BYTES) throw new CheckoutError('FILE_TOO_LARGE', `Tu archivo ${name} pesa más de 10 MB.`);
        file = { name, size, type: cleanText(raw.file.type, 100) || 'application/octet-stream' };
      }
    }

    return {
      position: index + 1,
      product,
      tier,
      quantity,
      lineTotal: tier.price * quantity,
      file,
      reviewLink: product.id === 'google' ? validUrl(raw.reviewLink) : null,
      notes: cleanText(raw.notes, 1000),
    };
  });
};

/* ---------- GET: estado de una sesión (página de compra exitosa) ---------- */

const sessionStatus = async (request: Request, sessionId: string) => {
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(sessionId)) return json(request, { error: 'Sesión no válida.' }, 400);
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.metadata?.platform !== PLATFORM) return json(request, { error: 'Sesión no válida.' }, 404);
  const paid = session.payment_status === 'paid' || session.payment_status === 'no_payment_required';
  const status = paid ? 'paid' : session.status === 'complete' ? 'pending' : session.status === 'expired' ? 'expired' : 'open';
  const firstName = (session.customer_details?.name || '').trim().split(/\s+/)[0] || null;
  return json(request, { orderNumber: session.metadata?.order_number ?? null, status, name: firstName });
};

/* ---------- POST: crear pedido + sesión de Stripe ---------- */

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(request) });

  if (request.method === 'GET') {
    try {
      const sessionId = new URL(request.url).searchParams.get('session_id') || '';
      return await sessionStatus(request, sessionId);
    } catch (error) {
      console.error('holatap-checkout status', error);
      return json(request, { error: 'No pudimos consultar el pago.' }, 500);
    }
  }

  if (request.method !== 'POST') return json(request, { error: 'Método no permitido.' }, 405);

  let orderId: string | null = null;
  try {
    const body = await request.json().catch(() => null);
    const items = prepareItems(body?.items);
    const context = body?.context && typeof body.context === 'object' ? body.context : {};
    const total = items.reduce((sum, item) => sum + item.lineTotal, 0);

    // 1. Pedido
    const { data: order, error: orderError } = await supabase.from('orders').insert({
      platform: PLATFORM,
      subtotal: total,
      total,
      shipping_amount: 0,
      shipping_method: 'Envío gratis',
      source_page: cleanText(context.page, 500) || null,
      referrer: cleanText(context.referrer, 500) || null,
      utm: context.utm && typeof context.utm === 'object' && !Array.isArray(context.utm) ? context.utm : null,
      user_agent: cleanText(request.headers.get('user-agent'), 500) || null,
      client_cart: body.items,
    }).select('id, order_number').single();
    if (orderError) throw orderError;
    orderId = order.id;

    // 2. Productos
    const { data: savedItems, error: itemsError } = await supabase.from('order_items').insert(items.map((item) => ({
      order_id: order.id,
      position: item.position,
      product_id: item.product.id,
      product_name: item.product.name,
      stripe_product_id: item.product.stripeProductId,
      stripe_price_id: item.tier.stripePriceId,
      pricing_tier: item.tier.label,
      pack_size: null,
      quantity: item.quantity,
      cards_count: item.quantity,
      unit_price: item.tier.price,
      compare_at_unit_price: item.product.compareAt,
      line_total: item.lineTotal,
      // Las tarjetas de presentación de HolaTap siempre llevan la marca del cliente.
      design: item.product.id === 'google' ? null : 'custom',
      logo_pending: item.product.id !== 'google' && !item.file,
      review_link_pending: item.product.id === 'google' && !item.reviewLink,
      customer_notes: item.notes || null,
    }))).select('id, position');
    if (itemsError) throw itemsError;
    const itemId = new Map(savedItems.map((row) => [row.position, row.id]));

    // 3. Enlace de reseñas de Google
    const links = items.filter((item) => item.reviewLink).map((item) => ({
      order_id: order.id,
      order_item_id: itemId.get(item.position),
      position: 1,
      url: item.reviewLink,
    }));
    if (links.length) {
      const { error } = await supabase.from('order_review_links').insert(links);
      if (error) throw error;
    }

    // 4. Logos: registro + URL firmada para que el navegador los suba
    const uploads: { position: number; signedUrl: string; path: string }[] = [];
    for (const item of items) {
      if (!item.file) continue;
      const path = `holatap/${order.order_number}-${order.id}/${item.position}-${safeFileName(item.file.name)}`;
      const { error: fileError } = await supabase.from('order_files').insert({
        order_id: order.id,
        order_item_id: itemId.get(item.position),
        bucket: FILES_BUCKET,
        storage_path: path,
        original_name: item.file.name,
        content_type: item.file.type,
        size_bytes: item.file.size,
      });
      if (fileError) throw fileError;
      const { data: signed, error: signError } = await supabase.storage.from(FILES_BUCKET).createSignedUploadUrl(path);
      if (signError) throw signError;
      uploads.push({ position: item.position, signedUrl: signed.signedUrl, path });
    }

    // 5. Sesión de Stripe Checkout (un renglón por precio)
    const lineItems = new Map<string, number>();
    for (const item of items) lineItems.set(item.tier.stripePriceId, (lineItems.get(item.tier.stripePriceId) || 0) + item.quantity);

    const page = cleanText(context.page, 300);
    const cancelBase = page.startsWith(SITE) ? page.split('?')[0] : `${SITE}/catalogo.html`;
    const metadata = { platform: PLATFORM, order_id: order.id, order_number: String(order.order_number) };

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      locale: 'es',
      line_items: [...lineItems].map(([price, quantity]) => ({ price, quantity })),
      client_reference_id: order.id,
      metadata,
      payment_intent_data: { metadata, description: `Pedido HolaTap #${order.order_number}` },
      customer_creation: 'always',
      billing_address_collection: 'auto',
      phone_number_collection: { enabled: true },
      shipping_address_collection: { allowed_countries: ['MX'] },
      shipping_options: [{
        shipping_rate_data: {
          type: 'fixed_amount',
          display_name: 'Envío gratis',
          fixed_amount: { amount: 0, currency: 'mxn' },
          delivery_estimate: {
            minimum: { unit: 'business_day', value: 3 },
            maximum: { unit: 'business_day', value: 5 },
          },
        },
      }],
      custom_text: {
        submit: { message: 'Después del pago te contactamos para confirmar el diseño de tus tarjetas antes de producirlas.' },
      },
      success_url: `${SITE}/compra-exitosa.html?pedido=${order.order_number}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${cancelBase}?pago=cancelado`,
    });

    // Candado: si los precios de Stripe no coinciden con el catálogo, no se cobra.
    if (session.amount_total !== cents(total)) {
      await stripe.checkout.sessions.expire(session.id).catch(() => null);
      throw new Error(`Total distinto: catálogo ${total} MXN, Stripe ${session.amount_total} centavos. Revisa los precios de Stripe.`);
    }

    await supabase.from('orders').update({
      stripe_checkout_session_id: session.id,
      stripe_checkout_url: session.url,
      stripe_livemode: session.livemode,
      updated_at: new Date().toISOString(),
    }).eq('id', order.id);
    await supabase.from('order_events').insert({
      order_id: order.id,
      event_type: 'checkout_session_created',
      to_status: 'pending_payment',
      data: { session_id: session.id, amount_total: session.amount_total, line_items: [...lineItems] },
    });

    return json(request, { orderId: order.id, orderNumber: order.order_number, checkoutUrl: session.url, uploads });
  } catch (error) {
    const known = error instanceof CheckoutError;
    console.error('holatap-checkout', error);
    if (orderId) {
      await supabase.from('orders').update({ status: 'cancelled', cancelled_at: new Date().toISOString() }).eq('id', orderId);
      await supabase.from('order_events').insert({
        order_id: orderId,
        event_type: 'checkout_error',
        to_status: 'cancelled',
        data: { message: error instanceof Error ? error.message : String(error) },
      });
    }
    return json(
      request,
      {
        error: known ? error.message : 'No pudimos preparar el pago. Intenta de nuevo en unos minutos.',
        code: known ? error.code : 'CHECKOUT_FAILED',
      },
      known ? 400 : 500,
    );
  }
});
