-- Elimina las ventas de prueba 110 y 116, conserva las ventas 85 y 117,
-- revierte su actividad asociada de puntos/cupones/correos y crea la protección
-- única para butacas emitidas o utilizadas.
-- Ejecutar completo en Supabase SQL Editor.

begin;

do $guard$
begin
  if not exists (
    select 1 from public.ventas where id = 110 and esta_pagado and not esta_cancelada
  ) or not exists (
    select 1 from public.ventas where id = 116 and esta_pagado and not esta_cancelada
  ) then
    raise exception 'Las ventas 110 y 116 no están en el estado esperado; no se modificó ningún dato.';
  end if;

  if not exists (
    select 1 from public.entradas
    where id = 679 and venta_id = 110 and funcion_id = 5
      and fila = 'A' and asiento = 1 and estado_entrada = 'emitida'
  ) or not exists (
    select 1 from public.entradas
    where id = 685 and venta_id = 116 and funcion_id = 9
      and fila = 'R' and asiento = 1 and estado_entrada = 'utilizada'
  ) then
    raise exception 'Las entradas 679 y 685 no coinciden con los datos revisados; no se modificó ningún dato.';
  end if;
end;
$guard$;

create temporary table usuarios_puntos_ventas_prueba
on commit drop
as
select distinct usuario_id
from public.movimientos_puntos
where venta_id in (110, 116);

delete from public.correos_simulados where venta_id in (110, 116);
delete from public.creditos_invitados where venta_origen_id in (110, 116);
delete from public.cupones_usados where venta_id in (110, 116);
delete from public.detalle_venta where venta_id in (110, 116);
delete from public.movimientos_puntos where venta_id in (110, 116);

-- Recalcula sólo los saldos de clientes que tenían movimientos asociados a esas ventas.
update public.puntos_clientes as pc
set saldo = coalesce((
      select sum(mp.puntos)::integer
      from public.movimientos_puntos as mp
      where mp.usuario_id = pc.usuario_id
    ), 0),
    actualizado_en = now()
where pc.usuario_id in (
  select usuario_id from usuarios_puntos_ventas_prueba
);

-- entradas_venta_id_fkey tiene ON DELETE CASCADE.
delete from public.ventas where id in (110, 116);

do $duplicates$
begin
  if exists (
    select 1
    from public.entradas
    where estado_entrada in ('emitida', 'utilizada')
    group by funcion_id, fila, asiento
    having count(*) > 1
  ) then
    raise exception 'Quedan butacas duplicadas emitidas/utilizadas. La transacción se revirtió; revisar duplicados antes de crear el índice.';
  end if;
end;
$duplicates$;

create unique index if not exists entradas_butaca_emitida_utilizada_unica
  on public.entradas (funcion_id, fila, asiento)
  where estado_entrada in ('emitida', 'utilizada');

drop index if exists public.entradas_butaca_emitida_unica;

-- Limpia el trigger alternativo si se llegó a ejecutar una versión anterior.
drop trigger if exists proteger_butaca_ocupada on public.entradas;
drop function if exists public.proteger_butaca_ocupada();

commit;
