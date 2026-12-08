create or replace function public.record_purchase_batch_with_funding(
  p_store_id uuid,
  p_lines jsonb,
  p_purchase_date date,
  p_funding_source text,
  p_payment_method text default 'cash',
  p_lender_name text default null,
  p_loan_due_date date default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth
as $function$
declare
  v_user_id uuid := auth.uid();
  v_line jsonb;
  v_product_id uuid;
  v_packages numeric;
  v_loose numeric;
  v_package_cost numeric;
  v_result record;
  v_items jsonb := '[]'::jsonb;
  v_total_cost numeric(14,2) := 0;
  v_total_quantity numeric(14,3) := 0;
  v_count integer := 0;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if not private.is_store_owner(p_store_id) then raise exception 'Only the store owner can record purchases'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then raise exception 'Purchase lines must be an array'; end if;
  v_count := jsonb_array_length(p_lines);
  if v_count < 1 or v_count > 50 then raise exception 'A purchase receipt must contain between 1 and 50 products'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) as item(line)
    group by line->>'product_id' having count(*) > 1
  ) then raise exception 'Duplicate product lines are not allowed'; end if;

  for v_line in select value from jsonb_array_elements(p_lines)
  loop
    if jsonb_typeof(v_line) <> 'object' then raise exception 'Each purchase line must be an object'; end if;
    v_product_id := nullif(v_line->>'product_id','')::uuid;
    v_packages := coalesce(nullif(v_line->>'package_quantity','')::numeric,0);
    v_loose := coalesce(nullif(v_line->>'loose_units','')::numeric,0);
    v_package_cost := nullif(v_line->>'package_cost','')::numeric;
    if v_product_id is null then raise exception 'Every purchase line requires a product'; end if;
    if v_packages < 0 or v_loose < 0 or trunc(v_packages) <> v_packages or trunc(v_loose) <> v_loose then
      raise exception 'Package and loose quantities must be non-negative whole numbers';
    end if;
    if v_packages = 0 and v_loose = 0 then raise exception 'Every product line must have a quantity'; end if;
    if v_package_cost is null or v_package_cost <= 0 then raise exception 'Package cost must be greater than zero'; end if;

    select * into v_result from public.record_purchase_with_funding(
      p_store_id, v_product_id, v_packages, v_loose, v_package_cost,
      p_purchase_date, 'Ununuzi wa stock (risiti ya bidhaa nyingi)',
      p_funding_source, p_payment_method, p_lender_name, p_loan_due_date
    );
    if v_result.quantity_added is null or v_result.quantity_added <= 0 then raise exception 'Purchase line did not confirm stock addition'; end if;
    v_total_quantity := v_total_quantity + v_result.quantity_added;
    v_total_cost := v_total_cost + v_result.total_cost;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'product_id',v_product_id,'quantity_added',v_result.quantity_added,
      'total_cost',v_result.total_cost,'new_stock',v_result.new_stock
    ));
  end loop;
  return jsonb_build_object('items',v_items,'item_count',v_count,'total_quantity_added',v_total_quantity,'total_cost',v_total_cost);
end;
$function$;
revoke all on function public.record_purchase_batch_with_funding(uuid,jsonb,date,text,text,text,date) from public, anon;
grant execute on function public.record_purchase_batch_with_funding(uuid,jsonb,date,text,text,text,date) to authenticated;