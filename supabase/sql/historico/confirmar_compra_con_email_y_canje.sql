
declare
  v_usuario_id uuid := auth.uid();
  v_es_anonimo boolean;
  v_email text;
  v_codigo text := nullif(upper(btrim(coalesce(p_codigo_credito_invitado, ''))), '');
  v_credito_id bigint;
  v_credito_disponible numeric(12, 2) := 0;
  v_credito_aplicado numeric(12, 2) := 0;
  v_saldo_pendiente numeric(12, 2);
  v_venta_id bigint;
  v_precio_final numeric(12, 2);
  v_credito_usado numeric(12, 2) := 0;
  v_forma_pago smallint;
begin
  if v_usuario_id is null then
    raise exception 'Se requiere una sesión para comprar.';
  end if;

  v_es_anonimo := coalesce((auth.jwt() ->> 'is_anonymous')::boolean, true);

  if v_es_anonimo then
    -- Solo al invitado se le pide ingresar un correo de contacto.
    v_email := nullif(lower(btrim(coalesce(p_email_contacto, ''))), '');

    if v_email is null or position('@' in v_email) = 0 then
      raise exception 'Ingresá un correo válido.';
    end if;
  else
    -- El correo de cuenta se obtiene automáticamente; no se pide al cliente.
    v_email := coalesce(
      nullif(lower(btrim(coalesce(p_email_contacto, ''))), ''),
      nullif(lower(btrim(coalesce(auth.jwt() ->> 'email', ''))), ''),
      (
        select nullif(lower(btrim(u.email)), '')
        from auth.users as u
        where u.id = v_usuario_id
      ),
      (
        select nullif(lower(btrim(p.email)), '')
        from public.profiles as p
        where p.id = v_usuario_id
      )
    );

    if v_email is null then
      raise exception 'No pudimos obtener el correo de tu cuenta.';
    end if;
  end if;

  if v_codigo is not null then
    select c.id, c.saldo
    into v_credito_id, v_credito_disponible
    from public.creditos_invitados as c
    where c.codigo = v_codigo
      and c.estado = 'disponible'
      and c.saldo > 0
    for update;

    if not found then
      raise exception 'El código de canje no es válido o ya fue utilizado.';
    end if;
  end if;

  v_venta_id := public.confirmar_compra_con_credito(
    p_funcion_id,
    p_butacas,
    p_productos,
    coalesce(
      p_forma_pago,
      case when v_codigo is not null then 9::smallint else null end
    ),
    p_total,
    p_usar_saldo,
    p_codigo_cupon,
    p_recompensa
  );

  select v.precio_final, coalesce(v.credito_usado, 0), v.forma_pago
  into v_precio_final, v_credito_usado, v_forma_pago
  from public.ventas as v
  where v.id = v_venta_id
  for update;

  v_saldo_pendiente := greatest(0, v_precio_final - v_credito_usado);

  if v_codigo is not null then
    if v_saldo_pendiente <= 0 then
      raise exception 'La compra ya está cubierta; no hace falta aplicar el código.';
    end if;

    v_credito_aplicado := least(v_credito_disponible, v_saldo_pendiente);

    if v_credito_aplicado <= 0 then
      raise exception 'El código no tiene saldo disponible.';
    end if;

    update public.creditos_invitados
    set saldo = saldo - v_credito_aplicado,
        estado = case
          when saldo - v_credito_aplicado <= 0 then 'consumido'
          else 'disponible'
        end,
        actualizado_en = now()
    where id = v_credito_id;

    v_credito_usado := v_credito_usado + v_credito_aplicado;
    v_saldo_pendiente := greatest(0, v_precio_final - v_credito_usado);
  end if;

  if v_saldo_pendiente > 0 and p_forma_pago is null then
    raise exception 'El código no cubre todo el importe. Seleccioná otro medio de pago.';
  end if;

  update public.ventas
  set email_contacto = v_email,
      credito_usado = v_credito_usado,
      codigo_credito_invitado = case when v_codigo is not null then v_codigo else null end,
      forma_pago = case
        when v_saldo_pendiente = 0 and v_credito_usado > 0 then 5
        else v_forma_pago
      end
  where id = v_venta_id;

  insert into public.correos_simulados (
    venta_id,
    funcion_id,
    destinatario,
    tipo,
    asunto,
    contenido
  )
  values (
    v_venta_id,
    p_funcion_id,
    v_email,
    'comprobante',
    'Comprobante de compra (simulado)',
    jsonb_build_object(
      'venta_id', v_venta_id,
      'entradas', coalesce((
        select jsonb_agg(jsonb_build_object(
          'codigo', e.codigo_validacion,
          'fila', e.fila,
          'asiento', e.asiento
        ) order by e.id)
        from public.entradas as e
        where e.venta_id = v_venta_id
      ), '[]'::jsonb),
      'productos', coalesce((
        select jsonb_agg(jsonb_build_object(
          'nombre', coalesce(p.nombre, 'Producto'),
          'cantidad', d.cantidad,
          'precio_unitario', d.precio_unitario
        ) order by p.nombre)
        from public.detalle_venta as d
        left join public.productos as p on p.id = d.producto_id
        where d.venta_id = v_venta_id
      ), '[]'::jsonb),
      'total', v_precio_final,
      'credito_usado', v_credito_usado
    )
  );

  return v_venta_id;
end;

