-- Las butacas emitidas o utilizadas siguen ocupadas. Las canceladas se liberan.
-- Ejecutar completo en Supabase SQL Editor.

create or replace function public.obtener_butacas_ocupadas(p_funcion_id bigint)
returns table (fila text, asiento integer)
language sql
stable
security definer
set search_path to ''
as $function$
  select e.fila, e.asiento::integer
  from public.entradas as e
  join public.ventas as v on v.id = e.venta_id
  where e.funcion_id = p_funcion_id
    and e.estado_entrada in ('emitida', 'utilizada')
    and v.esta_pagado = true
    and v.esta_cancelada = false;
$function$;

revoke all on function public.obtener_butacas_ocupadas(bigint) from public;
grant execute on function public.obtener_butacas_ocupadas(bigint) to anon, authenticated;

notify pgrst, 'reload schema';
