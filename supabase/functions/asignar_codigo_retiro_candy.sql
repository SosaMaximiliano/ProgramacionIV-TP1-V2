
declare
  v_codigo text;
begin
  if exists (
    select 1
    from public.ventas as v
    where v.id = new.venta_id
      and v.codigo_retiro_candy is not null
  ) then
    return new;
  end if;

  loop
    v_codigo := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    if exists (
      select 1 from public.ventas as v where v.codigo_retiro_candy = v_codigo
    ) or exists (
      select 1 from public.entradas as e where e.codigo_validacion = v_codigo
    ) then
      continue;
    end if;

    begin
      update public.ventas
      set codigo_retiro_candy = v_codigo
      where id = new.venta_id
        and codigo_retiro_candy is null;
      return new;
    exception when unique_violation then
      -- Si otra compra obtuvo el mismo código al mismo tiempo, se genera otro.
      null;
    end;
  end loop;
end;

