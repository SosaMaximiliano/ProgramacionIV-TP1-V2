
  select
    p.id,
    p.nombre,
    p.imagen,
    p.sinopsis,
    p.duracion,
    p.genero,
    p.clasificacion_edad,
    p.fecha_estreno,
    p.esta_disponible,
    count(e.id)::bigint as entradas_vendidas
  from public.peliculas p
  join public.funciones f on f.pelicula_id = p.id
  join public.entradas e on e.funcion_id = f.id
  join public.ventas v on v.id = e.venta_id
  where v.esta_pagado is true
    and coalesce(v.esta_cancelada, false) is false
    and e.estado_entrada in ('emitida', 'utilizada')
  group by p.id
  order by count(e.id) desc, p.id
  limit 3;

