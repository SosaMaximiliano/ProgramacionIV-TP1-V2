-- Validación atómica de entrada con control de rol, pago, cancelación y horario.
-- Ejecutar completo en Supabase SQL Editor.

create or replace function public.validar_entrada(p_entrada_id bigint)
returns public.entradas
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_entrada public.entradas%rowtype;
  v_pagada boolean;
  v_compra_cancelada boolean;
  v_inicio_funcion timestamptz;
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

  select e.* into v_entrada
  from public.entradas as e
  where e.id = p_entrada_id
  for update;

  if not found then
    raise exception 'No encontramos esa entrada.' using errcode = 'P0002';
  end if;

  if v_entrada.estado_entrada <> 'emitida' then
    raise exception 'La entrada no está disponible: su estado es %.', v_entrada.estado_entrada
      using errcode = '22023';
  end if;

  select v.esta_pagado, v.esta_cancelada
  into v_pagada, v_compra_cancelada
  from public.ventas as v
  where v.id = v_entrada.venta_id;

  if not found or v_pagada is distinct from true or v_compra_cancelada is distinct from false then
    raise exception 'La entrada no pertenece a una compra pagada y vigente.'
      using errcode = '22023';
  end if;

  select (f.fecha + f.hora) at time zone 'America/Argentina/Buenos_Aires'
  into v_inicio_funcion
  from public.funciones as f
  where f.id = v_entrada.funcion_id
    and f.esta_cancelada = false;

  if not found or v_inicio_funcion is null then
    raise exception 'La función no existe o fue cancelada.' using errcode = '22023';
  end if;

  if now() < v_inicio_funcion then
    raise exception 'La entrada se puede validar a partir del comienzo de la función.'
      using errcode = '22023';
  end if;

  update public.entradas as e
  set estado_entrada = 'utilizada'
  where e.id = p_entrada_id
    and e.estado_entrada = 'emitida'
  returning e.* into v_entrada;

  if not found then
    raise exception 'La entrada ya fue validada por otra operación.' using errcode = '22023';
  end if;

  return v_entrada;
end;
$function$;

revoke all on function public.validar_entrada(bigint) from public, anon;
grant execute on function public.validar_entrada(bigint) to authenticated;

notify pgrst, 'reload schema';
