# HolaTap: Supabase + Stripe

HolaTap comparte el proyecto de Supabase de TapLoop (`ejhkjyofrazyxtxkohfo`).
La columna **`platform`** distingue de qué sitio viene cada renglón:

| Valor | Origen |
|---|---|
| `taploop` | Valor por defecto. Todo lo anterior y lo que siga enviando TapLoop (no cambia nada allá). |
| `holatap` | Formulario de cotización de www.holatap.com.mx y pedidos de su webhook de Stripe. |

Tablas con `platform`: `quote_requests`, `orders`, `stripe_events` (y la vista `order_overview`).
Las tablas de la app (`digital_cards`, `nfc_cards`, `users`, etc.) no se tocan.

## Qué hay aquí

| Archivo | Qué hace |
|---|---|
| `migrations/20261226000000_plataforma_holatap.sql` | Agrega `platform` (default `taploop`), sus checks e índices, y la suma a `order_overview`. Solo agrega; se puede correr dos veces. |
| `functions/holatap-checkout/` | Tienda: valida el carrito, calcula el precio por volumen (catálogo con los IDs de Stripe), crea el pedido con `platform = 'holatap'`, da URLs firmadas para subir logos (bucket `order-files`, carpeta `holatap/`) y abre Stripe Checkout. Con `GET ?session_id=` dice a la página de compra exitosa si el pago está pagado o pendiente (OXXO). |
| `functions/holatap-stripe-webhook/` | Webhook de Stripe de HolaTap. Crea el pedido desde la sesión de Checkout / Payment Link y lo actualiza (OXXO, vencido, reembolso, disputa). No toca la función `stripe-webhook` de TapLoop. |

El formulario del sitio (`site.js`) inserta en `quote_requests` con la llave pública
y `platform: 'holatap'`. La política pública existente exige nombre, correo, producto y cantidad.

## Publicar (una sola vez)

```bash
cd ~/Documents/holatap.com.mx
supabase link --project-ref ejhkjyofrazyxtxkohfo

# 1. Columna platform (o pega el .sql en Supabase → SQL Editor)
supabase db query --linked -f supabase/migrations/20261226000000_plataforma_holatap.sql

# 2. Funciones
supabase functions deploy holatap-checkout --no-verify-jwt
supabase functions deploy holatap-stripe-webhook --no-verify-jwt
```

3. En Stripe (cuenta de HolaTap) → Workbench → Webhooks → el destino:
   - **Endpoint URL:** `https://ejhkjyofrazyxtxkohfo.supabase.co/functions/v1/holatap-stripe-webhook`
   - Eventos: `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
     `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`,
     `charge.dispute.created`
4. Llaves (no van en el código ni en GitHub):

```bash
supabase secrets set HOLATAP_STRIPE_SECRET_KEY=sk_live_xxx HOLATAP_STRIPE_WEBHOOK_SECRET=whsec_xxx
```

Puede ser una *restricted key* (`rk_live_…`) con lectura de Checkout Sessions, Products y PaymentIntents.

5. Stripe → el destino → **Send test event** → `checkout.session.completed`. Debe responder 200.

## Productos

Para que cada producto quede en `order_items`, en Stripe → Products → el producto →
Metadata agrega `holatap_product` = `pvc`, `metal` o `google` (y `pack_size` si es paquete).
Sin metadata se deduce del nombre ("metálica", "reseñas/Google", "PVC/NFC").
Lo que no se reconozca queda igual en `orders.client_cart`.

## Ver lo de HolaTap en Supabase

```sql
select * from quote_requests where platform = 'holatap' order by created_at desc;
select * from order_overview where platform = 'holatap';
```

## Cambiar precios

Viven en dos lugares y deben coincidir:

- `functions/holatap-checkout/index.ts` → `CATALOG` (lo que se cobra; vuelve a publicar la función).
- `tienda.js` → `PRODUCTS` y la caja de compra de cada página de producto (lo que se muestra).

Si un precio de Stripe no coincide con `CATALOG`, la función cancela la sesión y no cobra
(queda el error en los logs de la función).
