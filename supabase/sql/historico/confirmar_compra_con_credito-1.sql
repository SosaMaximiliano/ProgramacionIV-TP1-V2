
declare
  v_usuario_id uuid := auth.uid();
  v_es_anonimo boolean;
  v_saldo numeric(12, 2) := 0;
  v_venta_id bigint;
  v_precio_final numeric(12, 2);
  v_credito_usado numeric(12, 2) := 0;
begin
  if v_usuario_id is null then
    raise exception 'Se requiere una sesión para comprar.' using errcode = '28000';
  end if;

  v_es_anonimo := coalesce((auth.jwt() ->> 'is_anonymous')::boolean, true);

  if not v_es_anonimo then
    insert into public.credito_clientes (usuario_id, saldo)
    values (v_usuario_id, 0)
    on conflict (usuario_id) do nothing;

    select c.saldo into v_saldo
    from public.credito_clientes c
    where c.usuario_id = v_usuario_id
    for update;
  end if;

  -- Es la sobrecarga usada por la aplicación: 5 argumentos, incluye detalle de productos.
  v_venta_id := public.confirmar_compra(
    p_funcion_id, p_butacas, p_productos, p_forma_pago, p_total
  );

  select v.precio_final into v_precio_final
  from public.ventas v
  where v.id = v_venta_id;

  v_credito_usado := least(v_saldo, v_precio_final);

  if v_credito_usado > 0 then
    update public.credito_clientes
    set saldo = saldo - v_credito_usado,
        actualizado_en = now()
    where usuario_id = v_usuario_id;

    update public.ventas
    set precio_final = precio_final - v_credito_usado
    where id = v_venta_id;
  end if;

  return v_venta_id;
end;

