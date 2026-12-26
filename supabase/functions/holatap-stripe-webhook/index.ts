// Webhook de Stripe de HolaTap (www.holatap.com.mx).
//
// Vive en el mismo proyecto de Supabase que TapLoop, pero es una función aparte:
// NO modifica ni reemplaza la función `stripe-webhook` de TapLoop.
// Todo lo que escribe lleva platform = 'holatap'.
//
// HolaTap cobra con Payment Links o sesiones de Checkout creadas en Stripe (no hay carrito
// en el sitio), así que el pedido se CREA aquí a partir de la sesión de Stripe.
//
// Eventos (los 6 del destino en Stripe):
//   checkout.session.completed            → crea el pedido (pagado, o pendiente si es OXXO/transferencia)
//   checkout.session.async_payment_succeeded → OXXO/transferencia pagado → 'paid'
//   checkout.session.async_payment_failed → voucher vencido → 'payment_failed'
//   checkout.session.expired              → carrito abandonado (solo se guarda si dejó su correo)
//   charge.refunded                       → 'refunded' (o nota de reembolso parcial)
//   charge.dispute.created                → nota y evento de disputa
//
// Secretos (supabase secrets set):
//   HOLATAP_STRIPE_SECRET_KEY      sk_live_… / rk_live_… de la cuenta de Stripe de HolaTap
//   HOLATAP_STRIPE_WEBHOOK_SECRET  whsec_… del destino creado en Stripe
// Se publica con --no-verify-jwt: la seguridad la da la firma de Stripe.

import Stripe from 'npm:stripe@17.7.0';
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const PLATFORM = 'holatap';

const stripe = new Stripe(Deno.env.get('HOLATAP_STRIPE_SECRET_KEY') ?? '', {
  apiVersion: '2025-02-24.acacia',
  httpClient: Stripe.createFetchHttpClient(),
});
const cryptoProvider = Stripe.createSubtleCryptoProvider();

const supabase = createClient(
  Deno.env.get('SUPABASE_URL') ?? '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  { auth: { persistSession: false } },
);

type ProductId = 'pvc' | 'metal' | 'google';
type Session = Stripe.Checkout.Session;

const pesos = (cents: number | null | undefined) => (typeof cents === 'number' ? cents / 100 : null);
const now = () => new Date().toISOString();
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

// Estados "tempranos": un aviso nuevo de Stripe puede moverlos. Si el pedido ya avanzó
// (pagado, en diseño, enviado…) un aviso repetido o atrasado no lo regresa.
const EARLY = new Set(['pending_payment', 'expired', 'payment_failed']);

// ¿La sesión es de HolaTap?
// - metadata.platform manda si existe (la tienda de HolaTap siempre lo pone).
// - Sin platform pero con metadata.order_id es de la tienda de TapLoop: no se toca
//   (importa solo si ambas marcas usaran la misma cuenta de Stripe).
// - Sin nada: Payment Link o Checkout creado a mano en la cuenta de HolaTap.
const isHolatap = (session: Session) => {
  const platform = session.metadata?.platform;
  if (platform) return platform === PLATFORM;
  return !session.metadata?.order_id;
};

// Qué producto es: metadata del producto en Stripe (holatap_product o product_id = pvc|metal|google)
// y, si no hay, se deduce del nombre.
const productIdFor = (product: Stripe.Product | null, description: string): ProductId | null => {
  const meta = (product?.metadata?.holatap_product || product?.metadata?.product_id || '').toLowerCase();
  if (meta === 'pvc' || meta === 'metal' || meta === 'google') return meta;
  const text = `${product?.name ?? ''} ${description}`.toLowerCase();
  if (/rese[ñn]a|google/.test(text)) return 'google';
  if (/met[aá]l/.test(text)) return 'metal';
  if (/pvc|nfc|tarjeta/.test(text)) return 'pvc';
  return null;
};

// Revisa en Storage qué logos sí se subieron y actualiza su estado.
const verifyFiles = async (orderId: string) => {
  const { data: files } = await supabase.from('order_files').select('id, bucket, storage_path, order_item_id').eq('order_id', orderId);
  for (const file of files ?? []) {
    const slash = file.storage_path.lastIndexOf('/');
    const folder = file.storage_path.slice(0, slash);
    const name = file.storage_path.slice(slash + 1);
    const { data: found } = await supabase.storage.from(file.bucket).list(folder, { search: name, limit: 1 });
    const uploaded = Boolean(found?.some((object) => object.name === name));
    await supabase.from('order_files').update({
      upload_status: uploaded ? 'uploaded' : 'missing',
      uploaded_at: uploaded ? now() : null,
    }).eq('id', file.id);
    // Si el logo no llegó, el producto queda con logo pendiente para pedirlo al cliente.
    if (!uploaded) await supabase.from('order_items').update({ logo_pending: true }).eq('id', file.order_item_id);
  }
};

const logEvent = (orderId: string, eventType: string, data: unknown, from?: string | null, to?: string | null) => (
  supabase.from('order_events').insert({ order_id: orderId, event_type: eventType, data, from_status: from ?? null, to_status: to ?? null })
);

const shippingOf = (session: Session) => (
  (session as unknown as { collected_information?: { shipping_details?: Stripe.Checkout.Session.ShippingDetails } })
    .collected_information?.shipping_details ?? session.shipping_details ?? null
);

// Guarda (crea o actualiza) el pedido de una sesión de Checkout.
// Devuelve el id del pedido, o null si la sesión no es de HolaTap / no hay nada que guardar.
const saveSession = async (sessionId: string, statusOverride?: 'paid' | 'payment_failed' | 'expired') => {
  const session = await stripe.checkout.sessions.retrieve(sessionId, {
    expand: ['line_items.data.price.product', 'payment_intent'],
  });
  if (!isHolatap(session)) return null;

  // Pedido creado por la tienda (holatap-checkout): viene en metadata.order_id.
  // Si no (Payment Link), se busca por la sesión.
  const byOrderId = session.metadata?.order_id;
  const { data: existing, error: findError } = byOrderId
    ? await supabase.from('orders').select('id, status, platform, paid_at').eq('id', byOrderId).maybeSingle()
    : await supabase.from('orders').select('id, status, platform, paid_at').eq('stripe_checkout_session_id', session.id).maybeSingle();
  if (findError) throw findError;
  if (existing && existing.platform !== PLATFORM) return null;

  const details = session.customer_details;
  // Un carrito abandonado sin correo no sirve para recuperarlo: no se guarda.
  if (!existing && statusOverride === 'expired' && !details?.email) return null;

  const paid = session.payment_status === 'paid' || session.payment_status === 'no_payment_required';
  const wanted = statusOverride ?? (paid ? 'paid' : 'pending_payment');
  const status = !existing || EARLY.has(existing.status) ? wanted : existing.status;

  const shipping = shippingOf(session);
  const paymentIntent = typeof session.payment_intent === 'object' ? session.payment_intent : null;
  const lineItems = session.line_items?.data ?? [];
  const shippingAmount = pesos(session.total_details?.amount_shipping) ?? 0;

  const fields = {
    platform: PLATFORM,
    status,
    payment_status: session.payment_status,
    currency: session.currency ?? 'mxn',
    subtotal: pesos(session.amount_subtotal) ?? 0,
    total: pesos(session.amount_total) ?? 0,
    amount_subtotal_paid: paid ? pesos(session.amount_subtotal) : null,
    amount_total_paid: paid ? pesos(session.amount_total) : null,
    amount_tax_paid: paid ? pesos(session.total_details?.amount_tax) : null,
    discount_amount: pesos(session.total_details?.amount_discount) ?? 0,
    shipping_amount: shippingAmount,
    shipping_method: session.shipping_cost ? (shippingAmount === 0 ? 'Envío gratis' : 'Envío con costo') : null,
    customer_email: details?.email ?? null,
    customer_name: details?.name ?? null,
    customer_phone: details?.phone ?? null,
    customer_tax_ids: details?.tax_ids?.length ? details.tax_ids : null,
    billing_address: details?.address ?? null,
    shipping_name: shipping?.name ?? null,
    shipping_phone: details?.phone ?? null,
    shipping_line1: shipping?.address?.line1 ?? null,
    shipping_line2: shipping?.address?.line2 ?? null,
    shipping_city: shipping?.address?.city ?? null,
    shipping_state: shipping?.address?.state ?? null,
    shipping_postal_code: shipping?.address?.postal_code ?? null,
    shipping_country: shipping?.address?.country ?? null,
    stripe_checkout_session_id: session.id,
    stripe_checkout_url: session.url ?? null,
    stripe_payment_intent_id: paymentIntent?.id ?? (typeof session.payment_intent === 'string' ? session.payment_intent : null),
    stripe_customer_id: typeof session.customer === 'string' ? session.customer : session.customer?.id ?? null,
    stripe_payment_method_types: paymentIntent?.payment_method_types ?? session.payment_method_types ?? null,
    stripe_livemode: session.livemode,
    stripe_session_raw: session,
    ...(existing && byOrderId ? {} : { source_page: session.payment_link
      ? `stripe:payment_link:${typeof session.payment_link === 'string' ? session.payment_link : session.payment_link.id}`
      : 'stripe:checkout' }),
    locale: session.locale ?? 'es-MX',
    // Lo que compró tal cual lo reporta Stripe (si el pedido viene de la tienda, su carrito
    // original se conserva en client_cart y esto va en stripe_session_raw).
    ...(existing && byOrderId ? {} : { client_cart: {
      line_items: lineItems.map((item) => ({
        description: item.description,
        quantity: item.quantity,
        amount_total: pesos(item.amount_total),
        price_id: item.price?.id ?? null,
        product_id: typeof item.price?.product === 'string' ? item.price.product : item.price?.product?.id ?? null,
      })),
      custom_fields: session.custom_fields ?? [],
      metadata: session.metadata ?? {},
    } }),
    ...(status === 'paid' && !existing?.paid_at ? { paid_at: now() } : {}),
    ...(status === 'expired' ? { expired_at: now() } : {}),
    updated_at: now(),
  };

  if (existing) {
    const { error } = await supabase.from('orders').update(fields).eq('id', existing.id);
    if (error) throw error;
    if (existing.status !== status) await logEvent(existing.id, 'status_changed', { session_id: session.id }, existing.status, status);
    if (status === 'paid' || status === 'pending_payment') await verifyFiles(existing.id);
    return existing.id as string;
  }

  const { data: created, error } = await supabase.from('orders').insert(fields).select('id').single();
  if (error) {
    // Dos avisos simultáneos de la misma sesión: el otro ya lo creó.
    if (error.code === '23505') {
      const { data: again } = await supabase.from('orders').select('id').eq('stripe_checkout_session_id', session.id).maybeSingle();
      return (again?.id as string) ?? null;
    }
    throw error;
  }
  const orderId = created.id as string;

  // Productos reconocidos → order_items (el resto queda en client_cart).
  const items = lineItems.flatMap((item, index) => {
    const product = typeof item.price?.product === 'object' && !('deleted' in item.price.product && item.price.product.deleted)
      ? item.price.product as Stripe.Product
      : null;
    const productId = productIdFor(product, item.description ?? '');
    if (!productId || !item.price) return [];
    const quantity = item.quantity ?? 1;
    const packSize = Number(product?.metadata?.pack_size) || null;
    return [{
      order_id: orderId,
      position: index + 1,
      product_id: productId,
      product_name: product?.name ?? item.description ?? productId,
      stripe_product_id: product?.id ?? String(item.price.product),
      stripe_price_id: item.price.id,
      pricing_tier: session.payment_link ? 'payment_link' : 'checkout',
      pack_size: packSize,
      quantity,
      cards_count: quantity * (packSize ?? 1),
      unit_price: pesos(item.price.unit_amount) ?? 0,
      line_total: pesos(item.amount_total) ?? 0,
      review_link_pending: productId === 'google',
    }];
  });
  if (items.length) {
    const { error: itemsError } = await supabase.from('order_items').insert(items);
    if (itemsError) throw itemsError;
  }
  await logEvent(orderId, 'created_from_stripe', { session_id: session.id, items: items.length, line_items: lineItems.length }, null, status);
  return orderId;
};

// Pedido de HolaTap a partir de un PaymentIntent (reembolsos y disputas).
const orderByPaymentIntent = async (paymentIntent: string | Stripe.PaymentIntent | null) => {
  const id = typeof paymentIntent === 'string' ? paymentIntent : paymentIntent?.id;
  if (!id) return null;
  const { data } = await supabase.from('orders')
    .select('id, status, internal_notes')
    .eq('stripe_payment_intent_id', id)
    .eq('platform', PLATFORM)
    .maybeSingle();
  return data;
};

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response('Método no permitido', { status: 405 });

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      await request.text(),
      request.headers.get('stripe-signature') ?? '',
      Deno.env.get('HOLATAP_STRIPE_WEBHOOK_SECRET') ?? '',
      undefined,
      cryptoProvider,
    );
  } catch (error) {
    console.error('Firma de Stripe no válida', error);
    return new Response('Firma no válida', { status: 400 });
  }

  // Idempotencia: Stripe puede reenviar el mismo evento.
  const { data: prior } = await supabase.from('stripe_events')
    .select('processed_at, platform')
    .eq('id', event.id)
    .maybeSingle();
  if (prior?.processed_at && prior.platform === PLATFORM) return reply({ received: true, duplicate: true });

  let orderId: string | null = null;
  try {
    switch (event.type) {
      case 'checkout.session.completed':
        orderId = await saveSession((event.data.object as Session).id);
        break;
      case 'checkout.session.async_payment_succeeded':
        orderId = await saveSession((event.data.object as Session).id, 'paid');
        break;
      case 'checkout.session.async_payment_failed':
        orderId = await saveSession((event.data.object as Session).id, 'payment_failed');
        break;
      case 'checkout.session.expired':
        orderId = await saveSession((event.data.object as Session).id, 'expired');
        break;
      case 'charge.refunded': {
        const charge = event.data.object as Stripe.Charge;
        const order = await orderByPaymentIntent(charge.payment_intent);
        if (order) {
          orderId = order.id;
          const full = charge.amount_refunded >= charge.amount;
          if (full && order.status !== 'refunded') {
            await supabase.from('orders').update({ status: 'refunded', refunded_at: now(), updated_at: now() }).eq('id', order.id);
          }
          await logEvent(order.id, full ? 'refunded' : 'partially_refunded', {
            amount_refunded: pesos(charge.amount_refunded),
            charge_id: charge.id,
          }, order.status, full ? 'refunded' : order.status);
        }
        break;
      }
      case 'charge.dispute.created': {
        const dispute = event.data.object as Stripe.Dispute;
        const order = await orderByPaymentIntent(dispute.payment_intent);
        if (order) {
          orderId = order.id;
          const due = dispute.evidence_details?.due_by
            ? new Date(dispute.evidence_details.due_by * 1000).toISOString().slice(0, 10)
            : 'sin fecha';
          const note = `Disputa abierta (${dispute.reason}) por $${pesos(dispute.amount)} ${dispute.currency.toUpperCase()}. Responder en Stripe antes de ${due}.`;
          await supabase.from('orders').update({
            internal_notes: [order.internal_notes, note].filter(Boolean).join('\n'),
            updated_at: now(),
          }).eq('id', order.id);
          await logEvent(order.id, 'dispute_created', { dispute_id: dispute.id, reason: dispute.reason, amount: pesos(dispute.amount), due_by: due });
        }
        break;
      }
      default:
        break;
    }

    // Solo se registra lo que sí es de HolaTap: así nunca se marca como "procesado"
    // un evento que le toca a la función de TapLoop.
    if (orderId) {
      await supabase.from('stripe_events').upsert({
        id: event.id,
        type: event.type,
        livemode: event.livemode,
        payload: event,
        platform: PLATFORM,
        order_id: orderId,
        processed_at: now(),
        error: null,
      });
      return reply({ received: true, order_id: orderId });
    }
    return reply({ received: true, ignored: true });
  } catch (error) {
    console.error('holatap-stripe-webhook', event.type, error);
    // Si el renglón ya existe y es de TapLoop (cuenta de Stripe compartida), no se pisa.
    if (!prior || prior.platform === PLATFORM) await supabase.from('stripe_events').upsert({
      id: event.id,
      type: event.type,
      livemode: event.livemode,
      payload: event,
      platform: PLATFORM,
      order_id: orderId,
      processed_at: null,
      error: error instanceof Error ? error.message : String(error),
    });
    // 500 para que Stripe reintente más tarde.
    return new Response('Error al procesar el evento', { status: 500 });
  }
});
