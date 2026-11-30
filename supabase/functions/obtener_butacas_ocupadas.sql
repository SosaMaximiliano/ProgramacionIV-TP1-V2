
  select e.fila, e.asiento::integer
  from public.entradas e
  join public.ventas v on v.id = e.venta_id
  where e.funcion_id = p_funcion_id
    and e.estado_entrada = 'emitida'
    and v.esta_pagado = true
    and v.esta_cancelada = false;

