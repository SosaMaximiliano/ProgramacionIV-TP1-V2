-- Ejecutar completo en Supabase SQL Editor.
-- El código se asigna a una venta solo cuando tiene productos en detalle_venta.

alter table public.ventas
  add column if not exists codigo_retiro_candy text,
  add column if not exists candy_retirado boolean not null default false,
  add column if not exists candy_retirado_en timestamptz;

-- Genera códigos para las compras anteriores que ya tienen productos.
do $block$
declare
  v_venta_id bigint;
  v_codigo text;
begin
  for v_venta_id in
    select distinct d.venta_id
    from public.detalle_venta as d
    join public.ventas as v on v.id = d.venta_id
    where v.codigo_retiro_candy is null
  loop
    loop
      v_codigo := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
      exit when not exists (
        select 1 from public.ventas as v where v.codigo_retiro_candy = v_codigo
      );
    end loop;

    update public.ventas
    set codigo_retiro_candy = v_codigo
    where id = v_venta_id;
  end loop;
end;
$block$;

create unique index if not exists ventas_codigo_retiro_candy_unico
  on public.ventas (codigo_retiro_candy)
  where codigo_retiro_candy is not null;

create or replace function public.asignar_codigo_retiro_candy()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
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
$function$;

revoke all on function public.asignar_codigo_retiro_candy() from public, anon, authenticated;
drop trigger if exists detalle_venta_asignar_codigo_retiro_candy on public.detalle_venta;
create trigger detalle_venta_asignar_codigo_retiro_candy
after insert on public.detalle_venta
for each row execute function public.asignar_codigo_retiro_candy();

create or replace function public.obtener_retiro_candy(p_codigo text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_resultado jsonb;
begin
  if auth.uid() is null or not exists (
    select 1
    from public.profiles as p
    where p.id = auth.uid()
      and p.rol in ('empleado', 'administrador')
  ) then
    raise exception 'Solo empleados y administradores pueden consultar retiros.'
      using errcode = '42501';
  end if;

  select jsonb_build_object(
    'venta_id', v.id,
    'codigo', v.codigo_retiro_candy,
    'fecha_venta', v.fecha_venta,
    'funcion_fecha', (
      select f.fecha
      from public.entradas as e
      join public.funciones as f on f.id = e.funcion_id
      where e.venta_id = v.id
      order by e.id
      limit 1
    ),
    'funcion_hora', (
      select f.hora
      from public.entradas as e
      join public.funciones as f on f.id = e.funcion_id
      where e.venta_id = v.id
      order by e.id
      limit 1
    ),
    'esta_pagado', v.esta_pagado,
    'esta_cancelada', v.esta_cancelada,
    'retirado', v.candy_retirado,
    'retirado_en', v.candy_retirado_en,
    'productos', (
      select jsonb_agg(jsonb_build_object(
        'nombre', coalesce(p.nombre, 'Producto'),
        'cantidad', d.cantidad,
        'precio_unitario', d.precio_unitario,
        'componentes', coalesce((
          select jsonb_agg(jsonb_build_object(
            'nombre', componente.nombre,
            'cantidad', cc.cantidad * d.cantidad
          ) order by componente.nombre)
          from public.combo_componentes as cc
          join public.productos as componente on componente.id = cc.producto_id
          where cc.combo_id = d.producto_id
        ), '[]'::jsonb)
      ) order by p.nombre)
      from public.detalle_venta as d
      left join public.productos as p on p.id = d.producto_id
      where d.venta_id = v.id
    )
  )
  into v_resultado
  from public.ventas as v
  where v.codigo_retiro_candy = upper(btrim(coalesce(p_codigo, '')))
    and exists (
      select 1 from public.detalle_venta as d where d.venta_id = v.id
    );

  return v_resultado;
end;
$function$;

create or replace function public.validar_retiro_candy(p_codigo text)
returns bigint
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_venta_id bigint;
  v_pagado boolean;
  v_cancelada boolean;
  v_retirado boolean;
  v_inicio_funcion timestamptz;
  v_cantidad_funciones integer;
begin
  if auth.uid() is null or not exists (
    select 1
    from public.profiles as p
    where p.id = auth.uid()
      and p.rol in ('empleado', 'administrador')
  ) then
    raise exception 'Solo empleados y administradores pueden registrar retiros.'
      using errcode = '42501';
  end if;

  select v.id, v.esta_pagado, v.esta_cancelada, v.candy_retirado
  into v_venta_id, v_pagado, v_cancelada, v_retirado
  from public.ventas as v
  where v.codigo_retiro_candy = upper(btrim(coalesce(p_codigo, '')))
  for update;

  if not found or not exists (
    select 1 from public.detalle_venta as d where d.venta_id = v_venta_id
  ) then
    raise exception 'No encontramos una compra de Candy Bar con ese código.'
      using errcode = 'P0002';
  end if;

  if not v_pagado or v_cancelada then
    raise exception 'La compra no está pagada o fue cancelada; no se puede entregar.'
      using errcode = '22023';
  end if;

  if v_retirado then
    raise exception 'Los productos de esta compra ya fueron retirados.'
      using errcode = '22023';
  end if;

  select
    count(distinct f.id)::integer,
    min((f.fecha + f.hora) at time zone 'America/Argentina/Buenos_Aires')
  into v_cantidad_funciones, v_inicio_funcion
  from public.entradas as e
  join public.funciones as f on f.id = e.funcion_id
  where e.venta_id = v_venta_id;

  if v_cantidad_funciones <> 1 or v_inicio_funcion is null then
    raise exception 'No se encontró la función asociada al retiro.'
      using errcode = '22023';
  end if;

  if now() < v_inicio_funcion then
    raise exception 'El Candy Bar se puede entregar a partir del comienzo de la función.'
      using errcode = '22023';
  end if;

  update public.ventas
  set candy_retirado = true,
      candy_retirado_en = now()
  where id = v_venta_id;

  return v_venta_id;
end;
$function$;

revoke all on function public.obtener_retiro_candy(text) from public, anon;
grant execute on function public.obtener_retiro_candy(text) to authenticated;
revoke all on function public.validar_retiro_candy(text) from public, anon;
grant execute on function public.validar_retiro_candy(text) to authenticated;

-- Si el Candy Bar ya fue entregado, la venta no se puede cancelar para evitar acreditar ese importe.
create or replace function public.impedir_cancelacion_despues_retiro_candy()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if new.esta_cancelada and not old.esta_cancelada and old.candy_retirado then
    raise exception 'No se puede cancelar una compra después de retirar el Candy Bar.'
      using errcode = '22023';
  end if;
  return new;
end;
$function$;

revoke all on function public.impedir_cancelacion_despues_retiro_candy() from public, anon, authenticated;
drop trigger if exists impedir_cancelacion_despues_retiro_candy on public.ventas;
create trigger impedir_cancelacion_despues_retiro_candy
before update of esta_cancelada on public.ventas
for each row execute function public.impedir_cancelacion_despues_retiro_candy();

notify pgrst, 'reload schema';
