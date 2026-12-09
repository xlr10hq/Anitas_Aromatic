-- ============================================================================
-- 0019_sprint9_dashboard_and_global_search_rpcs.sql
-- Sprint 9 (Backend) — Executive dashboard KPIs, unified global search and the
-- backward-compatible `available_qty` enhancement on the Sprint 7 FEFO preview.
--
-- TARGET: anita-aromatics-testing ONLY. Never run against production.
-- HOW TO RUN: run 0001 -> 0018 first, then paste this file into the SQL Editor.
--             Wrapped in one transaction. No new tables are created.
--
-- Access model:
--   admin  : full dashboard (inventory + procurement + orders + B2B/claims)
--            and every global-search group.
--   editor : identical to admin for both read-only RPCs.
--   viewer : dashboard `inventory` block only (procurement / orders /
--            b2b_and_claims are JSON `null`); global search covers products,
--            packaging and locations only (every staff-only group is `[]`).
--   anon / inactive staff: `42501` from both RPCs.
--
-- Both RPCs are SECURITY DEFINER, read-only, and return one snapshot-consistent
-- JSONB document so the dashboard / Cmd+K palette need a single round trip.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. get_dashboard_summary(p_days integer default 30) -> jsonb
--
--    One snapshot-consistent executive summary. All calendar maths uses the
--    IST calendar date (Asia/Kolkata) so a late-evening UTC timestamp never
--    lands on the wrong day for the operator.
-- ----------------------------------------------------------------------------
create or replace function public.get_dashboard_summary(
  p_days integer default 30
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_role        public.user_role := public.get_my_role();
  v_today       date;
  v_claim_month date;
  v_trend_start date;

  v_main_ids    uuid[] := '{}'::uuid[];

  -- Inventory (admin / editor / viewer)
  v_low_products   integer := 0;
  v_low_packaging  integer := 0;
  v_out_products   integer := 0;
  v_expiring_60d   integer := 0;
  v_expiring_90d   integer := 0;
  v_expired_stock  integer := 0;
  v_expiring       jsonb := '[]'::jsonb;

  -- Procurement (admin / editor)
  v_draft_pos        integer := 0;
  v_open_pos         integer := 0;
  v_receivable_pos   integer := 0;
  v_open_po_value    numeric(14, 2) := 0;

  -- Orders (admin / editor)
  v_pending_dispatch      integer := 0;
  v_dispatched_today      integer := 0;
  v_dispatched_period     integer := 0;
  v_period_net_revenue    numeric(14, 2) := 0;
  v_period_units          integer := 0;
  v_by_channel            jsonb := '[]'::jsonb;
  v_daily_trend           jsonb := '[]'::jsonb;

  -- B2B reorder + distributor claims (admin / editor)
  v_b2b_overdue              integer := 0;
  v_b2b_due_soon             integer := 0;
  v_pending_claims_count     integer := 0;
  v_pending_claims_variance  numeric(14, 2) := 0;
  v_all_open_claims_count    integer := 0;
  v_all_open_claims_variance numeric(14, 2) := 0;

  v_inventory   jsonb;
  v_procurement jsonb := null;
  v_orders      jsonb := null;
  v_b2b         jsonb := null;
begin
  -- 1.1 Authorisation --------------------------------------------------------
  if v_role is null then
    raise exception 'Permission denied: no active staff profile for the current session'
      using errcode = '42501';
  end if;

  -- 1.2 Input validation -----------------------------------------------------
  if p_days is null then
    p_days := 30;
  end if;

  if p_days < 1 or p_days > 365 then
    raise exception 'trend_days must be between 1 and 365 (received %)', p_days
      using errcode = '22023';
  end if;

  -- 1.3 IST calendar anchors ------------------------------------------------
  v_today := (now() at time zone 'Asia/Kolkata')::date;
  v_claim_month := date_trunc('month', v_today)::date;
  v_trend_start := v_today - (p_days - 1);

  select coalesce(array_agg(sl.id), '{}'::uuid[])
  into v_main_ids
  from public.storage_locations sl
  where sl.location_type = 'main_office'
    and sl.is_active = true;

  -- --------------------------------------------------------------------------
  -- 1.4 Inventory block — no supplier / buyer names, safe for viewers
  -- --------------------------------------------------------------------------

  -- Low-stock finished goods (matches getReorderQueue): active products with a
  -- reorder point, excluding pack-on-order kits, where Main Office available +
  -- incoming released PO qty is at or below the reorder point.
  with main_avail as (
    select sb.item_type, sb.item_id, coalesce(sum(sb.available), 0)::integer as available
    from public.stock_balances sb
    where sb.location_id = any(v_main_ids)
    group by sb.item_type, sb.item_id
  ),
  incoming as (
    select
      poi.item_type,
      poi.item_id,
      sum(greatest(poi.ordered_qty - poi.received_qty, 0))::integer as incoming_qty
    from public.purchase_order_items poi
    join public.purchase_orders po on po.id = poi.purchase_order_id
    where po.status in ('approved', 'sent', 'partially_received')
      and po.delivery_location_id = any(v_main_ids)
    group by poi.item_type, poi.item_id
  )
  select
    (count(*) filter (
      where p.reorder_point > 0
        and coalesce(ma.available, 0) + coalesce(inc.incoming_qty, 0) <= p.reorder_point
    ))::integer,
    (count(*) filter (where coalesce(ma.available, 0) <= 0))::integer
  into v_low_products, v_out_products
  from public.products p
  left join main_avail ma on ma.item_type = 'product' and ma.item_id = p.id
  left join incoming inc on inc.item_type = 'product' and inc.item_id = p.id
  where p.is_active = true
    and not (p.product_type = 'combo_kit' and p.kit_packing_mode = 'pack_on_order');

  -- Low-stock packaging at the Main Office (same incoming-PO rule).
  with main_avail as (
    select sb.item_type, sb.item_id, coalesce(sum(sb.available), 0)::integer as available
    from public.stock_balances sb
    where sb.location_id = any(v_main_ids)
    group by sb.item_type, sb.item_id
  ),
  incoming as (
    select
      poi.item_type,
      poi.item_id,
      sum(greatest(poi.ordered_qty - poi.received_qty, 0))::integer as incoming_qty
    from public.purchase_order_items poi
    join public.purchase_orders po on po.id = poi.purchase_order_id
    where po.status in ('approved', 'sent', 'partially_received')
      and po.delivery_location_id = any(v_main_ids)
    group by poi.item_type, poi.item_id
  )
  select (count(*) filter (
    where coalesce(ma.available, 0) + coalesce(inc.incoming_qty, 0) <= pm.reorder_point
  ))::integer
  into v_low_packaging
  from public.packaging_materials pm
  left join main_avail ma on ma.item_type = 'packaging' and ma.item_id = pm.id
  left join incoming inc on inc.item_type = 'packaging' and inc.item_id = pm.id
  where pm.is_active = true
    and pm.reorder_point > 0;

  -- Expiry buckets over in-stock product batches at active locations.
  select
    (count(*) filter (
      where b.expiry_date >= v_today and b.expiry_date <= v_today + 60
    ))::integer,
    (count(*) filter (
      where b.expiry_date > v_today + 60 and b.expiry_date <= v_today + 90
    ))::integer,
    (count(*) filter (where b.expiry_date < v_today))::integer
  into v_expiring_60d, v_expiring_90d, v_expired_stock
  from public.stock_balances sb
  join public.batches b on b.id = sb.batch_id
  join public.storage_locations sl on sl.id = sb.location_id
  where sb.item_type = 'product'
    and sb.available > 0
    and sl.is_active = true;

  -- Up to 20 soonest-expiring in-stock batches (expired included).
  select coalesce(
    jsonb_agg(g.entry order by g.sort_expiry asc, g.sort_batch asc, g.sort_location asc),
    '[]'::jsonb
  )
  into v_expiring
  from (
    select
      jsonb_build_object(
        'batch_id', b.id,
        'batch_number', b.batch_number,
        'product_id', p.id,
        'sku_code', p.sku_code,
        'product_name', p.name,
        'location_id', sl.id,
        'location_name', sl.name,
        'location_type', sl.location_type,
        'expiry_date', b.expiry_date,
        'days_to_expiry', (b.expiry_date - v_today),
        'expiry_bucket',
          case
            when b.expiry_date < v_today then 'expired'
            when b.expiry_date <= v_today + 60 then 'expiring_60d'
            else 'expiring_90d'
          end,
        'available', sb.available
      ) as entry,
      b.expiry_date as sort_expiry,
      b.id as sort_batch,
      sl.id as sort_location
    from public.stock_balances sb
    join public.batches b on b.id = sb.batch_id
    join public.products p on p.id = b.product_id
    join public.storage_locations sl on sl.id = sb.location_id
    where sb.item_type = 'product'
      and sb.available > 0
      and sl.is_active = true
      and b.expiry_date <= v_today + 90
    order by b.expiry_date asc, b.id asc, sl.id asc
    limit 20
  ) g;

  v_inventory := jsonb_build_object(
    'low_stock_products_count', v_low_products,
    'low_stock_packaging_count', v_low_packaging,
    'out_of_stock_products_count', v_out_products,
    'expiring_60d_count', v_expiring_60d,
    'expiring_90d_count', v_expiring_90d,
    'expired_in_stock_count', v_expired_stock,
    'expiring_batches', v_expiring
  );

  -- --------------------------------------------------------------------------
  -- 1.5 Staff-only blocks — JSON null for viewers
  -- --------------------------------------------------------------------------
  if v_role in ('admin', 'editor') then

    -- Procurement -----------------------------------------------------------
    select
      (count(*) filter (where po.status = 'draft'))::integer,
      (count(*) filter (
        where po.status in ('approved', 'sent', 'partially_received')
      ))::integer,
      (count(*) filter (
        where po.status in ('sent', 'partially_received')
      ))::integer,
      coalesce(
        (sum(po.total_amount) filter (
          where po.status in ('approved', 'sent', 'partially_received')
        )),
        0
      )::numeric(14, 2)
    into v_draft_pos, v_open_pos, v_receivable_pos, v_open_po_value
    from public.purchase_orders po;

    v_procurement := jsonb_build_object(
      'draft_pos_count', v_draft_pos,
      'open_pos_count', v_open_pos,
      'receivable_pos_count', v_receivable_pos,
      'open_po_value', v_open_po_value
    );

    -- Orders ----------------------------------------------------------------
    with period_orders as (
      select o.*
      from public.orders o
      where o.status = 'dispatched'
        and (o.dispatched_at at time zone 'Asia/Kolkata')::date
          between v_trend_start and v_today
    )
    select
      (select count(*)::integer
         from public.orders o
        where o.status = 'pending'),
      (select count(*)::integer
         from public.orders o
        where o.status = 'dispatched'
          and (o.dispatched_at at time zone 'Asia/Kolkata')::date = v_today),
      (select count(*)::integer from period_orders),
      (select coalesce(sum(po.net_amount), 0)::numeric(14, 2) from period_orders po),
      (select coalesce(sum(oi.total_quantity), 0)::integer
         from public.order_items oi
         join period_orders po on po.id = oi.order_id),
      (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'channel', c.channel,
              'order_count', c.order_count,
              'net_revenue', c.net_revenue
            )
            order by c.net_revenue desc, c.channel asc
          ),
          '[]'::jsonb
        )
        from (
          select
            po.channel,
            count(*)::integer as order_count,
            coalesce(sum(po.net_amount), 0)::numeric(14, 2) as net_revenue
          from period_orders po
          group by po.channel
        ) c
      ),
      (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'date', d.day,
              'dispatched_orders', coalesce(agg.dispatched_orders, 0),
              'net_revenue', coalesce(agg.net_revenue, 0::numeric(14, 2)),
              'b2b_revenue', coalesce(agg.b2b_revenue, 0::numeric(14, 2)),
              'marketplace_revenue',
                coalesce(agg.marketplace_revenue, 0::numeric(14, 2))
            )
            order by d.day
          ),
          '[]'::jsonb
        )
        from (
          select generate_series(
            v_trend_start::timestamp,
            v_today::timestamp,
            interval '1 day'
          )::date as day
        ) d
        left join (
          select
            (po.dispatched_at at time zone 'Asia/Kolkata')::date as day,
            count(*)::integer as dispatched_orders,
            coalesce(sum(po.net_amount), 0)::numeric(14, 2) as net_revenue,
            coalesce(
              sum(po.net_amount) filter (
                where po.channel in ('in_house', 'rupyz', 'distributor_direct')
              ),
              0
            )::numeric(14, 2) as b2b_revenue,
            coalesce(
              sum(po.net_amount) filter (
                where po.channel in ('shopify', 'amazon', 'flipkart')
              ),
              0
            )::numeric(14, 2) as marketplace_revenue
          from period_orders po
          group by 1
        ) agg on agg.day = d.day
      )
    into
      v_pending_dispatch,
      v_dispatched_today,
      v_dispatched_period,
      v_period_net_revenue,
      v_period_units,
      v_by_channel,
      v_daily_trend;

    v_orders := jsonb_build_object(
      'pending_dispatch_count', v_pending_dispatch,
      'dispatched_today_count', v_dispatched_today,
      'dispatched_period_count', v_dispatched_period,
      'dispatched_period_net_revenue', v_period_net_revenue,
      'dispatched_period_units', v_period_units,
      'by_channel', v_by_channel,
      'daily_trend', v_daily_trend
    );

    -- B2B reorder tracker (Sprint 8 buckets) --------------------------------
    select
      (count(*) filter (
        where (v_today - b.last_order_date) > 30
          or coalesce(b.next_reorder_due_date, b.last_order_date + 30) - v_today < 0
      ))::integer,
      (count(*) filter (
        where not (
            (v_today - b.last_order_date) > 30
            or coalesce(b.next_reorder_due_date, b.last_order_date + 30) - v_today < 0
          )
          and (
            (v_today - b.last_order_date) >= 23
            or coalesce(b.next_reorder_due_date, b.last_order_date + 30) - v_today <= 7
          )
      ))::integer
    into v_b2b_overdue, v_b2b_due_soon
    from public.buyers b
    where b.is_active = true
      and b.buyer_type in ('distributor', 'wholesale_retailer', 'salon')
      and b.house_channel is null
      and b.last_order_date is not null;

    -- Distributor claims ----------------------------------------------------
    select
      (count(*) filter (
        where c.status = 'pending' and c.claim_month = v_claim_month
      ))::integer,
      coalesce(
        sum(c.rupee_variance) filter (
          where c.status = 'pending' and c.claim_month = v_claim_month
        ),
        0
      )::numeric(14, 2),
      (count(*) filter (where c.status = 'pending'))::integer,
      coalesce(
        sum(c.rupee_variance) filter (where c.status = 'pending'),
        0
      )::numeric(14, 2)
    into
      v_pending_claims_count,
      v_pending_claims_variance,
      v_all_open_claims_count,
      v_all_open_claims_variance
    from public.distributor_claims c;

    v_b2b := jsonb_build_object(
      'b2b_overdue_count', v_b2b_overdue,
      'b2b_due_soon_count', v_b2b_due_soon,
      'current_claim_month', to_char(v_claim_month, 'YYYY-MM'),
      'pending_claims_count', v_pending_claims_count,
      'pending_claims_net_variance', v_pending_claims_variance,
      'all_open_claims_count', v_all_open_claims_count,
      'all_open_claims_net_variance', v_all_open_claims_variance
    );
  end if;

  return jsonb_build_object(
    'as_of_date', v_today,
    'trend_days', p_days,
    'role', v_role,
    'inventory', v_inventory,
    'procurement', v_procurement,
    'orders', v_orders,
    'b2b_and_claims', v_b2b
  );
end;
$$;

comment on function public.get_dashboard_summary(integer) is
  'Single-round-trip executive dashboard summary using the IST calendar date. `inventory` is returned to admin/editor/viewer (no supplier or buyer names); `procurement`, `orders` and `b2b_and_claims` are JSON null for viewers. Inactive staff raise 42501; p_days outside 1..365 raises 22023.';

revoke all on function public.get_dashboard_summary(integer) from public;
revoke all on function public.get_dashboard_summary(integer) from anon;
grant execute on function public.get_dashboard_summary(integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 2. global_search(p_query text, p_limit_per_group integer default 5) -> jsonb
--
--    Literal, case-insensitive substring search (strpos on lower()) so
--    operator SKUs such as `8906127050060(1)` match exactly — no wildcard,
--    escaping or `.or()` parsing is involved anywhere.
-- ----------------------------------------------------------------------------
create or replace function public.global_search(
  p_query text,
  p_limit_per_group integer default 5
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_role   public.user_role := public.get_my_role();
  v_term   text;
  v_limit  integer;

  v_products  jsonb := '[]'::jsonb;
  v_packaging jsonb := '[]'::jsonb;
  v_locations jsonb := '[]'::jsonb;
  v_suppliers jsonb := '[]'::jsonb;
  v_buyers    jsonb := '[]'::jsonb;
  v_pos       jsonb := '[]'::jsonb;
  v_orders    jsonb := '[]'::jsonb;
  v_grns      jsonb := '[]'::jsonb;

  v_total integer := 0;
begin
  -- 2.1 Authorisation --------------------------------------------------------
  if v_role is null then
    raise exception 'Permission denied: no active staff profile for the current session'
      using errcode = '42501';
  end if;

  -- 2.2 Input validation -----------------------------------------------------
  if p_query is null then
    raise exception 'A search term is required' using errcode = '22023';
  end if;

  -- `[[:cntrl:]]` is the POSIX class for every ASCII control character
  -- (0x00-0x1F) plus DEL (0x7F), i.e. the same set as [\x00-\x1f\x7f].
  v_term := btrim(regexp_replace(p_query, '[[:cntrl:]]', '', 'g'));

  if length(v_term) < 1 or length(v_term) > 120 then
    raise exception 'A search term must be between 1 and 120 characters'
      using errcode = '22023';
  end if;

  v_limit := coalesce(p_limit_per_group, 5);

  if v_limit < 1 or v_limit > 20 then
    raise exception 'limit_per_group must be between 1 and 20 (received %)', v_limit
      using errcode = '22023';
  end if;

  -- 2.3 Always searched: products / packaging / locations -------------------
  select coalesce(
    jsonb_agg(g.entry order by g.exact_rank desc, g.is_active desc, g.sort_name asc, g.sort_id asc),
    '[]'::jsonb
  )
  into v_products
  from (
    select
      jsonb_build_object(
        'id', p.id,
        'title', p.name,
        'subtitle', p.sku_code,
        'badge', p.product_type,
        'is_active', p.is_active,
        'href', '/masters/products'
      ) as entry,
      case when lower(coalesce(p.sku_code, '')) = lower(v_term) then 1 else 0 end as exact_rank,
      p.is_active as is_active,
      lower(p.name) as sort_name,
      p.id as sort_id
    from public.products p
    where strpos(lower(coalesce(p.sku_code, '')), lower(v_term)) > 0
       or strpos(lower(coalesce(p.name, '')), lower(v_term)) > 0
       or strpos(lower(coalesce(p.rupyz_product_id, '')), lower(v_term)) > 0
    order by exact_rank desc, p.is_active desc, lower(p.name) asc, p.id asc
    limit v_limit
  ) g;

  select coalesce(
    jsonb_agg(g.entry order by g.exact_rank desc, g.is_active desc, g.sort_name asc, g.sort_id asc),
    '[]'::jsonb
  )
  into v_packaging
  from (
    select
      jsonb_build_object(
        'id', pm.id,
        'title', pm.name,
        'subtitle', pm.packaging_code,
        'badge', pm.category,
        'is_active', pm.is_active,
        'href', '/masters/packaging'
      ) as entry,
      case when lower(coalesce(pm.packaging_code, '')) = lower(v_term) then 1 else 0 end
        as exact_rank,
      pm.is_active as is_active,
      lower(pm.name) as sort_name,
      pm.id as sort_id
    from public.packaging_materials pm
    where strpos(lower(coalesce(pm.packaging_code, '')), lower(v_term)) > 0
       or strpos(lower(coalesce(pm.name, '')), lower(v_term)) > 0
    order by exact_rank desc, pm.is_active desc, lower(pm.name) asc, pm.id asc
    limit v_limit
  ) g;

  select coalesce(
    jsonb_agg(g.entry order by g.exact_rank desc, g.is_active desc, g.sort_name asc, g.sort_id asc),
    '[]'::jsonb
  )
  into v_locations
  from (
    select
      jsonb_build_object(
        'id', sl.id,
        'title', sl.name,
        'subtitle', coalesce(sl.city, ''),
        'badge', sl.location_type,
        'is_active', sl.is_active,
        'href', '/masters/locations'
      ) as entry,
      case when lower(coalesce(sl.name, '')) = lower(v_term) then 1 else 0 end as exact_rank,
      sl.is_active as is_active,
      lower(sl.name) as sort_name,
      sl.id as sort_id
    from public.storage_locations sl
    where strpos(lower(coalesce(sl.name, '')), lower(v_term)) > 0
       or strpos(lower(coalesce(sl.city, '')), lower(v_term)) > 0
    order by exact_rank desc, sl.is_active desc, lower(sl.name) asc, sl.id asc
    limit v_limit
  ) g;

  -- 2.4 Staff-only groups: suppliers / buyers / POs / orders / GRNs ----------
  if v_role in ('admin', 'editor') then

    select coalesce(
      jsonb_agg(g.entry order by g.exact_rank desc, g.is_active desc, g.sort_name asc, g.sort_id asc),
      '[]'::jsonb
    )
    into v_suppliers
    from (
      select
        jsonb_build_object(
          'id', s.id,
          'title', s.name,
          'subtitle', coalesce(s.gstin, s.contact_name, ''),
          'badge', s.supplier_type,
          'is_active', s.is_active,
          'href', '/masters/suppliers'
        ) as entry,
        case when lower(coalesce(s.name, '')) = lower(v_term) then 1 else 0 end as exact_rank,
        s.is_active as is_active,
        lower(s.name) as sort_name,
        s.id as sort_id
      from public.suppliers s
      where strpos(lower(coalesce(s.name, '')), lower(v_term)) > 0
         or strpos(lower(coalesce(s.gstin, '')), lower(v_term)) > 0
         or strpos(lower(coalesce(s.contact_name, '')), lower(v_term)) > 0
      order by exact_rank desc, s.is_active desc, lower(s.name) asc, s.id asc
      limit v_limit
    ) g;

    select coalesce(
      jsonb_agg(g.entry order by g.exact_rank desc, g.is_active desc, g.sort_name asc, g.sort_id asc),
      '[]'::jsonb
    )
    into v_buyers
    from (
      select
        jsonb_build_object(
          'id', b.id,
          'title', b.company_name,
          'subtitle', coalesce(b.city, b.gstin, b.contact_person, ''),
          'badge', b.buyer_type,
          'is_active', b.is_active,
          'href', '/masters/buyers'
        ) as entry,
        case when lower(coalesce(b.company_name, '')) = lower(v_term) then 1 else 0 end
          as exact_rank,
        b.is_active as is_active,
        lower(b.company_name) as sort_name,
        b.id as sort_id
      from public.buyers b
      where strpos(lower(coalesce(b.company_name, '')), lower(v_term)) > 0
         or strpos(lower(coalesce(b.gstin, '')), lower(v_term)) > 0
         or strpos(lower(coalesce(b.contact_person, '')), lower(v_term)) > 0
         or strpos(lower(coalesce(b.phone, '')), lower(v_term)) > 0
         or strpos(lower(coalesce(b.city, '')), lower(v_term)) > 0
      order by exact_rank desc, b.is_active desc, lower(b.company_name) asc, b.id asc
      limit v_limit
    ) g;

    select coalesce(
      jsonb_agg(g.entry order by g.exact_rank desc, g.is_active desc, g.sort_date desc, g.sort_created desc, g.sort_id asc),
      '[]'::jsonb
    )
    into v_pos
    from (
      select
        jsonb_build_object(
          'id', po.id,
          'title', po.po_number,
          'subtitle', coalesce(s.name, ''),
          'badge', po.status,
          'is_active', po.status <> 'cancelled',
          'href', '/buying?view=orders&q=' || po.po_number
        ) as entry,
        case when lower(coalesce(po.po_number, '')) = lower(v_term) then 1 else 0 end
          as exact_rank,
        po.status <> 'cancelled' as is_active,
        po.order_date as sort_date,
        po.created_at as sort_created,
        po.id as sort_id
      from public.purchase_orders po
      left join public.suppliers s on s.id = po.supplier_id
      where strpos(lower(coalesce(po.po_number, '')), lower(v_term)) > 0
         or strpos(lower(coalesce(s.name, '')), lower(v_term)) > 0
         or strpos(lower(coalesce(po.notes, '')), lower(v_term)) > 0
      order by exact_rank desc, is_active desc, po.order_date desc, po.created_at desc, po.id asc
      limit v_limit
    ) g;

    select coalesce(
      jsonb_agg(g.entry order by g.exact_rank desc, g.is_active desc, g.sort_date desc, g.sort_created desc, g.sort_id asc),
      '[]'::jsonb
    )
    into v_orders
    from (
      select
        jsonb_build_object(
          'id', o.id,
          'title', o.order_number,
          'subtitle', coalesce(b.company_name, ''),
          'badge', o.status,
          'is_active', o.status <> 'cancelled',
          'href', '/orders?q=' || o.order_number
        ) as entry,
        case when lower(coalesce(o.order_number, '')) = lower(v_term) then 1 else 0 end
          as exact_rank,
        o.status <> 'cancelled' as is_active,
        o.order_date as sort_date,
        o.created_at as sort_created,
        o.id as sort_id
      from public.orders o
      left join public.buyers b on b.id = o.buyer_id
      where strpos(lower(coalesce(o.order_number, '')), lower(v_term)) > 0
         or strpos(lower(coalesce(o.external_order_id, '')), lower(v_term)) > 0
         or strpos(lower(coalesce(o.external_shipment_id, '')), lower(v_term)) > 0
         or strpos(lower(coalesce(o.customer_name, '')), lower(v_term)) > 0
         or strpos(lower(coalesce(o.awb_number, '')), lower(v_term)) > 0
         or strpos(lower(coalesce(b.company_name, '')), lower(v_term)) > 0
      order by exact_rank desc, is_active desc, o.order_date desc, o.created_at desc, o.id asc
      limit v_limit
    ) g;

    select coalesce(
      jsonb_agg(g.entry order by g.exact_rank desc, g.sort_date desc, g.sort_created desc, g.sort_id asc),
      '[]'::jsonb
    )
    into v_grns
    from (
      select
        jsonb_build_object(
          'id', g2.id,
          'title', g2.grn_number,
          'subtitle', concat_ws(' · ', po.po_number, s.name),
          'badge', po.po_type,
          'is_active', true,
          'href', '/buying?view=grns&gq=' || g2.grn_number
        ) as entry,
        case when lower(coalesce(g2.grn_number, '')) = lower(v_term) then 1 else 0 end
          as exact_rank,
        g2.received_date as sort_date,
        g2.created_at as sort_created,
        g2.id as sort_id
      from public.goods_receipt_notes g2
      left join public.purchase_orders po on po.id = g2.purchase_order_id
      left join public.suppliers s on s.id = g2.supplier_id
      where strpos(lower(coalesce(g2.grn_number, '')), lower(v_term)) > 0
         or strpos(lower(coalesce(g2.supplier_invoice_number, '')), lower(v_term)) > 0
         or strpos(lower(coalesce(po.po_number, '')), lower(v_term)) > 0
         or strpos(lower(coalesce(s.name, '')), lower(v_term)) > 0
      order by exact_rank desc, g2.received_date desc, g2.created_at desc, g2.id asc
      limit v_limit
    ) g;
  end if;

  v_total :=
    jsonb_array_length(v_products)
    + jsonb_array_length(v_packaging)
    + jsonb_array_length(v_locations)
    + jsonb_array_length(v_suppliers)
    + jsonb_array_length(v_buyers)
    + jsonb_array_length(v_pos)
    + jsonb_array_length(v_orders)
    + jsonb_array_length(v_grns);

  return jsonb_build_object(
    'query', v_term,
    'role', v_role,
    'groups', jsonb_build_object(
      'products', v_products,
      'packaging', v_packaging,
      'locations', v_locations,
      'suppliers', v_suppliers,
      'buyers', v_buyers,
      'purchase_orders', v_pos,
      'orders', v_orders,
      'grns', v_grns
    ),
    'total_count', v_total
  );
end;
$$;

comment on function public.global_search(text, integer) is
  'Unified Cmd+K search over products, packaging, locations, suppliers, buyers, purchase orders, orders and GRNs. Literal case-insensitive substring match (strpos) so parentheses/asterisks/percent signs in real SKUs match exactly. Viewers only receive products/packaging/locations; every staff-only group is []. Blank or >120-char terms and a limit outside 1..20 raise 22023.';

revoke all on function public.global_search(text, integer) from public;
revoke all on function public.global_search(text, integer) from anon;
grant execute on function public.global_search(text, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 3. FEFO preview enhancement — expose each allocated batch's available_qty
--
--    Backward compatible: the return shape only gains a field, so
--    dispatch_order() and every existing caller keep working. FefoDispatchDrawer
--    no longer needs a capped 500-row stock_balances lookup.
-- ----------------------------------------------------------------------------
create or replace function public._allocate_fefo_product(
  p_product_id  uuid,
  p_location_id uuid,
  p_required    integer,
  p_remaining   jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_remaining   jsonb := coalesce(p_remaining, '{}'::jsonb);
  v_left        integer := greatest(coalesce(p_required, 0), 0);
  v_batch       record;
  v_key         text;
  v_avail       integer;
  v_take        integer;
  v_allocations jsonb := '[]'::jsonb;
begin
  if v_left <= 0 then
    return jsonb_build_object('remaining', v_remaining, 'allocations', v_allocations, 'shortage', 0);
  end if;

  for v_batch in
    select
      b.id,
      b.batch_number,
      b.expiry_date,
      b.batch_mrp,
      coalesce(sb.available, 0) as available
    from public.batches b
    left join public.stock_balances sb
      on sb.item_type = 'product'
     and sb.item_id = b.product_id
     and sb.batch_id = b.id
     and sb.location_id = p_location_id
    where b.product_id = p_product_id
      and b.expiry_date >= current_date
    order by b.expiry_date asc, b.id asc
  loop
    exit when v_left <= 0;

    v_key := 'product:' || p_product_id::text || ':' || v_batch.id::text;

    if jsonb_exists(v_remaining, v_key) then
      v_avail := coalesce((v_remaining ->> v_key)::integer, 0);
    else
      v_avail := greatest(coalesce(v_batch.available, 0), 0);
    end if;

    if v_avail <= 0 then
      continue;
    end if;

    v_take := least(v_avail, v_left);
    v_remaining := jsonb_set(v_remaining, array[v_key], to_jsonb(v_avail - v_take), true);
    v_left := v_left - v_take;

    v_allocations := v_allocations || jsonb_build_array(
      jsonb_build_object(
        'batch_id', v_batch.id,
        'batch_number', v_batch.batch_number,
        'expiry_date', v_batch.expiry_date,
        'batch_mrp', v_batch.batch_mrp,
        -- Available on this batch BEFORE `quantity` is deducted (0019).
        'available_qty', v_avail,
        'quantity', v_take
      )
    );
  end loop;

  return jsonb_build_object(
    'remaining', v_remaining,
    'allocations', v_allocations,
    'shortage', greatest(v_left, 0)
  );
end;
$$;

comment on function public._allocate_fefo_product(uuid, uuid, integer, jsonb) is
  'Internal FEFO picker: walks non-expired product batches ordered expiry_date asc, batch_id asc, respects the running remaining map and returns allocations + shortage. Every allocation now also carries available_qty (pre-deduction availability). Not callable by API roles.';

revoke all on function public._allocate_fefo_product(uuid, uuid, integer, jsonb) from public;
revoke all on function public._allocate_fefo_product(uuid, uuid, integer, jsonb) from anon;
revoke all on function public._allocate_fefo_product(uuid, uuid, integer, jsonb) from authenticated;

create or replace function public.get_fefo_suggested_batches(
  p_order_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role                public.user_role := public.get_my_role();
  v_order               public.orders;
  v_item                public.order_items;
  v_product             public.products;
  v_component           record;
  v_link                record;
  v_alloc               jsonb;
  v_alloc_result        jsonb;
  v_remaining           jsonb := '{}'::jsonb;
  v_lines               jsonb := '[]'::jsonb;
  v_packaging           jsonb := '[]'::jsonb;
  v_line_allocations    jsonb;
  v_line_shortage       integer;
  v_required            integer;
  v_shortage            integer;
  v_pack_shortage       integer;
  v_component_count     integer;
  v_can_dispatch        boolean := true;
begin
  -- 5.1 Authorisation ---------------------------------------------------------
  if v_role is null then
    raise exception 'Permission denied: no active staff profile for the current session'
      using errcode = '42501';
  end if;

  if v_role not in ('admin', 'editor') then
    raise exception 'Permission denied: role % may not preview order dispatch', v_role
      using errcode = '42501';
  end if;

  -- 5.2 Read the pending order ------------------------------------------------
  select *
  into v_order
  from public.orders
  where id = p_order_id;

  if not found then
    raise exception 'Order % does not exist', p_order_id using errcode = '23503';
  end if;

  if v_order.status <> 'pending' then
    raise exception 'Only pending orders can be prepared for dispatch (current status: %)',
      v_order.status
      using errcode = '22023';
  end if;

  for v_item in
    select *
    from public.order_items
    where order_id = p_order_id
    order by created_at asc, id asc
  loop
    select *
    into v_product
    from public.products
    where id = v_item.product_id;

    if not found then
      raise exception 'Product % does not exist', v_item.product_id using errcode = '23503';
    end if;

    v_line_allocations := '[]'::jsonb;
    v_line_shortage := 0;

    if v_product.product_type = 'combo_kit'
       and v_product.kit_packing_mode = 'pack_on_order'
    then
      v_component_count := 0;

      for v_component in
        select
          kc.component_product_id,
          kc.qty_per_kit,
          p.sku_code,
          p.name
        from public.kit_components kc
        join public.products p on p.id = kc.component_product_id
        where kc.kit_product_id = v_product.id
        order by kc.component_product_id
      loop
        v_component_count := v_component_count + 1;

        if v_component.qty_per_kit::bigint * v_item.total_quantity > 100000000 then
          raise exception 'Required quantity for component % is too large', v_component.sku_code
            using errcode = '22023';
        end if;

        v_required := v_component.qty_per_kit * v_item.total_quantity;

        v_alloc_result := public._allocate_fefo_product(
          v_component.component_product_id,
          v_order.fulfilled_from_location_id,
          v_required,
          v_remaining
        );
        v_remaining := v_alloc_result -> 'remaining';
        v_shortage := coalesce((v_alloc_result ->> 'shortage')::integer, 0);
        v_line_shortage := v_line_shortage + v_shortage;

        if v_shortage > 0 then
          v_can_dispatch := false;
        end if;

        for v_alloc in
          select * from jsonb_array_elements(coalesce(v_alloc_result -> 'allocations', '[]'::jsonb))
        loop
          v_line_allocations := v_line_allocations || jsonb_build_array(
            jsonb_build_object(
              'product_id', v_component.component_product_id,
              'sku_code', v_component.sku_code,
              'product_name', v_component.name,
              'batch_id', v_alloc ->> 'batch_id',
              'batch_number', v_alloc ->> 'batch_number',
              'expiry_date', v_alloc ->> 'expiry_date',
              'batch_mrp', v_alloc -> 'batch_mrp',
              'available_qty', (v_alloc ->> 'available_qty')::integer,
              'quantity', (v_alloc ->> 'quantity')::integer
            )
          );
        end loop;
      end loop;

      if v_component_count = 0 then
        v_line_shortage := v_line_shortage + v_item.total_quantity;
        v_can_dispatch := false;
      end if;

      for v_link in
        select
          ppl.packaging_material_id,
          ppl.qty_per_unit,
          pm.packaging_code,
          pm.name
        from public.product_packaging_links ppl
        join public.packaging_materials pm on pm.id = ppl.packaging_material_id
        where ppl.product_id = v_product.id
        order by ppl.packaging_material_id
      loop
        if v_link.qty_per_unit::bigint * v_item.total_quantity > 100000000 then
          raise exception 'Required packaging quantity for % is too large', v_link.packaging_code
            using errcode = '22023';
        end if;

        v_required := v_link.qty_per_unit * v_item.total_quantity;

        v_alloc_result := public._allocate_fefo_packaging(
          v_link.packaging_material_id,
          v_order.fulfilled_from_location_id,
          v_required,
          v_remaining
        );
        v_remaining := v_alloc_result -> 'remaining';
        v_pack_shortage := coalesce((v_alloc_result ->> 'shortage')::integer, 0);
        v_line_shortage := v_line_shortage + v_pack_shortage;

        if v_pack_shortage > 0 then
          v_can_dispatch := false;
        end if;

        v_packaging := v_packaging || jsonb_build_array(
          jsonb_build_object(
            'order_item_id', v_item.id,
            'product_id', v_product.id,
            'packaging_material_id', v_link.packaging_material_id,
            'packaging_code', v_link.packaging_code,
            'name', v_link.name,
            'required_qty', v_required,
            'available_qty', (v_alloc_result ->> 'available')::integer,
            'shortage_qty', v_pack_shortage,
            'sufficient', v_pack_shortage = 0
          )
        );
      end loop;

    else
      v_required := v_item.total_quantity;

      v_alloc_result := public._allocate_fefo_product(
        v_product.id,
        v_order.fulfilled_from_location_id,
        v_required,
        v_remaining
      );
      v_remaining := v_alloc_result -> 'remaining';
      v_line_shortage := coalesce((v_alloc_result ->> 'shortage')::integer, 0);

      if v_line_shortage > 0 then
        v_can_dispatch := false;
      end if;

      for v_alloc in
        select * from jsonb_array_elements(coalesce(v_alloc_result -> 'allocations', '[]'::jsonb))
      loop
        v_line_allocations := v_line_allocations || jsonb_build_array(
          jsonb_build_object(
            'product_id', v_product.id,
            'sku_code', v_product.sku_code,
            'product_name', v_product.name,
            'batch_id', v_alloc ->> 'batch_id',
            'batch_number', v_alloc ->> 'batch_number',
            'expiry_date', v_alloc ->> 'expiry_date',
            'batch_mrp', v_alloc -> 'batch_mrp',
            'available_qty', (v_alloc ->> 'available_qty')::integer,
            'quantity', (v_alloc ->> 'quantity')::integer
          )
        );
      end loop;
    end if;

    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object(
        'order_item_id', v_item.id,
        'product_id', v_product.id,
        'sku_code', v_product.sku_code,
        'product_name', v_product.name,
        'product_type', v_product.product_type,
        'kit_packing_mode', v_product.kit_packing_mode,
        'billed_quantity', v_item.billed_quantity,
        'free_quantity', v_item.free_quantity,
        'total_quantity', v_item.total_quantity,
        'unit_mrp', v_item.unit_mrp,
        'product_allocations', v_line_allocations,
        'shortage_qty', v_line_shortage,
        'can_fulfil', v_line_shortage = 0
      )
    );
  end loop;

  return jsonb_build_object(
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'fulfilled_from_location_id', v_order.fulfilled_from_location_id,
    'can_dispatch', v_can_dispatch,
    'lines', v_lines,
    'packaging_requirements', v_packaging
  );
end;
$$;

comment on function public.get_fefo_suggested_batches(uuid) is
  'Read-only FEFO preview for a pending order. Tracks remaining availability across every line so shared SKUs, pack-on-order components and packaging are never double-counted. Every product allocation now also carries available_qty (0019) so the dispatch drawer needs no extra balance lookup. Admin/editor only.';

revoke all on function public.get_fefo_suggested_batches(uuid) from public;
revoke all on function public.get_fefo_suggested_batches(uuid) from anon;
grant execute on function public.get_fefo_suggested_batches(uuid) to authenticated;

commit;
