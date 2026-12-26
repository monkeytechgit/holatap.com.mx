-- HolaTap comparte la base de datos de TapLoop (proyecto ejhkjyofrazyxtxkohfo).
-- Esta migración SOLO AGREGA: la columna `platform` dice de qué sitio viene cada renglón.
--
--   'taploop'  → valor por defecto: todo lo que ya existe y lo que siga enviando TapLoop
--                (su sitio y sus funciones no cambian ni necesitan cambiar).
--   'holatap'  → cotizaciones del sitio www.holatap.com.mx y pedidos de su webhook de Stripe.
--
-- No toca digital_cards, nfc_cards, users ni ninguna otra tabla de la app.
-- Se puede correr más de una vez sin error.

-- 1. Cotizaciones (formulario del sitio)
alter table public.quote_requests
  add column if not exists platform text not null default 'taploop';

-- 2. Pedidos
alter table public.orders
  add column if not exists platform text not null default 'taploop';

-- 3. Avisos de Stripe recibidos
alter table public.stripe_events
  add column if not exists platform text not null default 'taploop';

-- Solo se aceptan los dos valores conocidos
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'quote_requests_platform_check') then
    alter table public.quote_requests
      add constraint quote_requests_platform_check check (platform in ('taploop', 'holatap'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'orders_platform_check') then
    alter table public.orders
      add constraint orders_platform_check check (platform in ('taploop', 'holatap'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'stripe_events_platform_check') then
    alter table public.stripe_events
      add constraint stripe_events_platform_check check (platform in ('taploop', 'holatap'));
  end if;
end $$;

-- Para filtrar rápido por sitio en el panel de Supabase
create index if not exists quote_requests_platform_created_idx on public.quote_requests (platform, created_at desc);
create index if not exists orders_platform_created_idx on public.orders (platform, created_at desc);

-- Vista de pedidos: misma definición que dejó TapLoop, con `platform` agregada al final
-- (create or replace permite añadir columnas al final sin romper a quien ya la usa).
create or replace view public.order_overview
with (security_invoker = true) as
select
  o.order_number,
  o.status,
  o.total,
  o.customer_name,
  o.customer_email,
  o.customer_phone,
  concat_ws(', ', o.shipping_line1, o.shipping_line2, o.shipping_city, o.shipping_state, o.shipping_postal_code) as shipping_address,
  (select string_agg(
      i.cards_count || ' × ' || i.product_name
        || coalesce(' (' || case i.design when 'taploop' then 'diseño TapLoop' when 'custom' then 'diseño personalizado' end || ')', ''),
      ' · ' order by i.position)
   from public.order_items i where i.order_id = o.id) as items,
  (select count(*) from public.order_files f where f.order_id = o.id and f.upload_status = 'uploaded') as files_uploaded,
  (select string_agg(l.url, ' , ' order by l.position) from public.order_review_links l where l.order_id = o.id) as review_links,
  (select string_agg(i.customer_notes, ' · ' order by i.position) from public.order_items i where i.order_id = o.id and i.customer_notes is not null) as customer_notes,
  exists (select 1 from public.order_items i where i.order_id = o.id and (i.review_link_pending or i.logo_pending)) as needs_customer_info,
  o.paid_at,
  o.created_at,
  o.id,
  o.platform
from public.orders o
order by o.created_at desc;

revoke all on public.order_overview from anon, authenticated;

-- La política pública de inserción de quote_requests ("Allow public quote request inserts")
-- no cambia: sigue exigiendo solution_type, approximate_quantity > 0, full_name y email.
-- El sitio de HolaTap envía además platform = 'holatap'.
