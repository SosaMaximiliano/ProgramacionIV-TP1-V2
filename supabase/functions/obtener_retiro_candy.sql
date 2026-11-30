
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

