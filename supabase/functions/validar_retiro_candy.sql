
declare
  v_venta_id bigint;
  v_pagado boolean;
  v_cancelada boolean;
  v_retirado boolean;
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

  update public.ventas
  set candy_retirado = true,
      candy_retirado_en = now()
  where id = v_venta_id;

  return v_venta_id;
end;

