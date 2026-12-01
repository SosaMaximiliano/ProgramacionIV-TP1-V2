-- Permite validar una entrada desde 30 minutos antes del inicio hasta el fin de la película.
-- Ejecutar completo en Supabase SQL Editor.

create or replace function public.validar_entrada(p_entrada_id bigint)
returns public.entradas
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_entrada public.entradas%rowtype;
  v_inicio timestamptz;
  v_fin timestamptz;
begin
  if auth.uid() is null or not exists (
    select 1
    from public.profiles as p
    where p.id = auth.uid()
      and p.rol in ('empleado', 'administrador')
  ) then
    raise exception 'Solo empleados y administradores pueden validar entradas.'
      using errcode = '42501';
  end if;

  update public.entradas as e
  set estado_entrada = 'utilizada'
  from public.funciones as f
  join public.peliculas as p on p.id = f.pelicula_id
  where e.id = p_entrada_id
    and e.funcion_id = f.id
    and e.estado_entrada = 'emitida'
    and exists (
      select 1
      from public.ventas as v
      where v.id = e.venta_id
        and v.esta_pagado = true
        and v.esta_cancelada = false
    )
    and now() >= (
      ((f.fecha::date + f.hora::time) at time zone 'America/Argentina/Buenos_Aires')
      - interval '30 minutes'
    )
    and now() < (
      ((f.fecha::date + f.hora::time) at time zone 'America/Argentina/Buenos_Aires')
      + (p.duracion * interval '1 minute')
    )
  returning e.* into v_entrada;

  if found then
    return v_entrada;
  end if;

  select
    (f.fecha::date + f.hora::time) at time zone 'America/Argentina/Buenos_Aires',
    ((f.fecha::date + f.hora::time) at time zone 'America/Argentina/Buenos_Aires')
      + (p.duracion * interval '1 minute')
  into v_inicio, v_fin
  from public.entradas as e
  join public.funciones as f on f.id = e.funcion_id
  join public.peliculas as p on p.id = f.pelicula_id
  where e.id = p_entrada_id;

  if not found then
    raise exception 'No encontramos esa entrada.' using errcode = 'P0002';
  end if;

  if now() < v_inicio - interval '30 minutes' then
    raise exception 'El ingreso se habilita 30 minutos antes del comienzo de la función.'
      using errcode = 'P0001';
  end if;

  if now() >= v_fin then
    raise exception 'La función ya finalizó. Esta entrada no es válida para ingresar.'
      using errcode = 'P0001';
  end if;

  raise exception
    'La entrada no existe, ya fue utilizada, no está emitida o su venta no está pagada o fue cancelada.'
    using errcode = 'P0002';
end;
$function$;

revoke all on function public.validar_entrada(bigint) from public, anon;
grant execute on function public.validar_entrada(bigint) to authenticated;

notify pgrst, 'reload schema';
