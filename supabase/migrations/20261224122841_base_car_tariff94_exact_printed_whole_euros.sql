CREATE OR REPLACE FUNCTION public.app_base_rental_price(p_group text, p_days integer, p_quantity integer DEFAULT 1, p_season_94 boolean DEFAULT false)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_group text := upper(trim(coalesce(p_group,'')));
  v_category text;
  v_days integer := greatest(1,coalesce(p_days,1));
  v_quantity integer := greatest(1,coalesce(p_quantity,1));
  v_row public.pricing%rowtype;
  v_price numeric := 0;
  v_christmas_rate jsonb;
begin
  v_category := case v_group
    when '50CC' then '50cc'
    when '125CC' then '125cc'
    when 'BICICLETA' then 'BICICLETA'
    when 'E-BIKE' then 'E-BIKE'
    else 'Grupo ' || v_group
  end;

  select * into v_row
  from public.pricing
  where active = true and upper(category) = upper(v_category)
  order by created_at desc
  limit 1;

  if not found then
    raise exception 'No hay una tarifa activa configurada para %', v_category;
  end if;

  -- Tarifa 94 is the published whole-euro car tariff, not a decimal markup.
  -- Keep the exact table available to the roles already allowed to call this
  -- invoker function; do not broaden access to the private tariff helper.
  if coalesce(p_season_94,false) then
    v_christmas_rate := '{"A":[94,169,239,301,353,395,428,56],"B":[104,187,265,333,390,437,473,62],"C":[119,214,303,381,446,499,541,71],"D":[138,248,352,442,518,579,628,83],"F":[164,295,418,525,615,689,746,98],"G":[224,375,507,637,746,836,905,119],"H":[260,492,705,860,1000,1138,1262,175],"I":[239,430,609,765,896,1004,1087,143],"J":[175,315,446,560,656,735,796,105],"K":[210,350,478,595,698,785,850,112],"L":[252,477,684,834,970,1104,1224,170],"Q":[322,574,815,1032,1212,1386,1542,218]}'::jsonb->v_group;
    if v_christmas_rate is not null then
      return case when v_days <= 7 then (v_christmas_rate->>(v_days-1))::numeric
        else (v_christmas_rate->>6)::numeric+(v_days-7)*(v_christmas_rate->>7)::numeric end;
    end if;
  end if;

  if v_row.pricing_type = 'daily_tiers' then
    v_price := (case
      when v_days <= 3 then coalesce(v_row.tier_1_3_daily,0)
      when v_days <= 7 then coalesce(v_row.tier_4_7_daily,0)
      else coalesce(v_row.tier_8_plus_daily,0)
    end) * v_days;
  else
    if v_days <= 7 then
      v_price := case v_days
        when 1 then coalesce(v_row.day_1,0)
        when 2 then coalesce(v_row.day_2,0)
        when 3 then coalesce(v_row.day_3,0)
        when 4 then coalesce(v_row.day_4,0)
        when 5 then coalesce(v_row.day_5,0)
        when 6 then coalesce(v_row.day_6,0)
        else coalesce(v_row.day_7,0)
      end;
    else
      v_price := coalesce(v_row.day_7,0) + coalesce(v_row.extra_day,0) * (v_days - 7);
    end if;
  end if;

  if v_group in ('BICICLETA','E-BIKE') then
    v_price := v_price * v_quantity;
  end if;

  if coalesce(p_season_94,false) then
    v_price := v_price * (1 + coalesce(v_row.season_94_markup,20) / 100);
  end if;

  if v_price <= 0 then
    raise exception 'La tarifa activa de % no devuelve un precio válido', v_category;
  end if;

  return round(v_price,2);
end;
$function$
;
