
declare
  v_funcion public.funciones%rowtype;
  v_pelicula text;
  v_venta public.ventas%rowtype;
  v_destinatario text;
  v_importe numeric(12, 2);
  v_codigo text;
  v_puntos integer;
  v_entradas_venta integer;
  v_cantidad_ventas integer := 0;
  v_cantidad_entradas integer := 0;
  v_codigos jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not exists (
    select 1
    from public.profiles as p
    where p.id = auth.uid()
      and p.rol = 'administrador'
  ) then
    raise exception 'Solo un administrador puede cancelar una función.'
      using errcode = '42501';
  end if;

  select f.* into v_funcion
  from public.funciones as f
  where f.id = p_funcion_id
  for update;

  if not found then
    raise exception 'No encontramos la función.' using errcode = 'P0002';
  end if;
  if v_funcion.esta_cancelada then
    raise exception 'Esta función ya está cancelada.' using errcode = '22023';
  end if;

  select p.nombre into v_pelicula
  from public.peliculas as p
  where p.id = v_funcion.pelicula_id;

  -- Bloquea ventas y entradas en orden estable para evitar carreras durante la cancelación.
  perform v.id
  from public.ventas as v
  where v.esta_cancelada = false
    and exists (
      select 1 from public.entradas as e
      where e.venta_id = v.id and e.funcion_id = p_funcion_id
    )
  order by v.id
  for update;

  perform e.id
  from public.entradas as e
  join public.ventas as v on v.id = e.venta_id
  where e.funcion_id = p_funcion_id
    and v.esta_cancelada = false
  order by e.id
  for update of e;

  if exists (
    select 1
    from public.ventas as v
    where v.esta_cancelada = false
      and exists (
        select 1 from public.entradas as e
        where e.venta_id = v.id and e.funcion_id = p_funcion_id
      )
      and (
        not v.esta_pagado
        or v.candy_retirado
        or (select count(distinct e2.funcion_id)
            from public.entradas as e2 where e2.venta_id = v.id) <> 1
        or exists (
          select 1 from public.entradas as e3
          where e3.venta_id = v.id and e3.estado_entrada <> 'emitida'
        )
      )
  ) then
    raise exception
      'No se puede cancelar: hay una compra impaga, una entrada ya utilizada o productos de Candy Bar ya retirados.'
      using errcode = '22023';
  end if;

  for v_venta in
    select v.*
    from public.ventas as v
    where v.esta_cancelada = false
      and exists (
        select 1 from public.entradas as e
        where e.venta_id = v.id and e.funcion_id = p_funcion_id
      )
    order by v.id
    for update
  loop
    v_importe := greatest(
      0,
      coalesce(v_venta.subtotal, 0) - coalesce(v_venta.descuento_importe, 0)
    );
    v_destinatario := nullif(btrim(v_venta.email_contacto), '');

    if v_destinatario is null and v_venta.cliente_id is not null then
      select coalesce(p.email, u.email) into v_destinatario
      from auth.users as u
      left join public.profiles as p on p.id = u.id
      where u.id = v_venta.cliente_id;
    end if;

    if v_destinatario is null then
      raise exception 'La compra % no tiene un correo de contacto para notificar.', v_venta.id
        using errcode = '22023';
    end if;

    if nullif(btrim(v_venta.email_contacto), '') is not null then
      -- Los clientes invitados reciben un código de canje individual de ocho caracteres.
      loop
        v_codigo := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
        exit when not exists (
          select 1 from public.creditos_invitados as ci where ci.codigo = v_codigo
        ) and not exists (
          select 1 from public.entradas as e where e.codigo_validacion = v_codigo
        ) and not exists (
          select 1 from public.ventas as vx where vx.codigo_retiro_candy = v_codigo
        );
      end loop;

      insert into public.creditos_invitados (
        venta_origen_id, codigo, saldo, estado, actualizado_en
      ) values (
        v_venta.id, v_codigo, v_importe, 'disponible', now()
      );

      update public.ventas
      set codigo_credito_invitado = v_codigo
      where id = v_venta.id;

      v_codigos := v_codigos || jsonb_build_array(jsonb_build_object(
        'venta_id', v_venta.id,
        'destinatario', v_destinatario,
        'codigo', v_codigo,
        'importe', v_importe
      ));
    else
      -- El crédito de cuenta registrada se acredita dentro de esta misma transacción.
      insert into public.credito_clientes (usuario_id, saldo)
      values (v_venta.cliente_id, 0)
      on conflict (usuario_id) do nothing;

      update public.credito_clientes
      set saldo = saldo + v_importe,
          actualizado_en = now()
      where usuario_id = v_venta.cliente_id;

      -- Revierte los puntos ganados por la venta, siguiendo la regla de cancelar compra.
      select coalesce(sum(mp.puntos), 0)::integer into v_puntos
      from public.movimientos_puntos as mp
      where mp.venta_id = v_venta.id
        and mp.usuario_id = v_venta.cliente_id
        and mp.tipo = 'compra';

      if v_puntos > 0 then
        update public.puntos_clientes
        set saldo = saldo - v_puntos,
            actualizado_en = now()
        where usuario_id = v_venta.cliente_id
          and saldo >= v_puntos;

        if not found then
          raise exception
            'No se puede cancelar la compra % porque los puntos ganados ya fueron utilizados.',
            v_venta.id
            using errcode = '22023';
        end if;

        insert into public.movimientos_puntos (usuario_id, venta_id, puntos, tipo)
        values (v_venta.cliente_id, v_venta.id, -v_puntos, 'cancelacion');
      end if;

      delete from public.cupones_usados as cu
      where cu.venta_id = v_venta.id
        and cu.usuario_id = v_venta.cliente_id;
    end if;

    update public.entradas
    set estado_entrada = 'cancelada'
    where venta_id = v_venta.id;

    update public.ventas
    set esta_cancelada = true
    where id = v_venta.id;

    insert into public.correos_simulados (
      venta_id, funcion_id, destinatario, tipo, asunto, contenido
    ) values (
      v_venta.id,
      p_funcion_id,
      v_destinatario,
      'cancelacion_funcion',
      'Se canceló tu función de cine',
      jsonb_build_object(
        'venta_id', v_venta.id,
        'pelicula', v_pelicula,
        'fecha', v_funcion.fecha,
        'hora', v_funcion.hora,
        'importe_acreditable', v_importe,
        'codigo_canje', case
          when nullif(btrim(v_venta.email_contacto), '') is not null then v_codigo
          else null
        end,
        'mensaje', case
          when nullif(btrim(v_venta.email_contacto), '') is not null
            then 'La función fue cancelada. Usá el código de canje para aplicar el crédito a otra compra.'
          else 'La función fue cancelada. El importe quedó acreditado en tu cuenta.'
        end
      )
    );

    v_cantidad_ventas := v_cantidad_ventas + 1;
    select count(*)::integer into v_entradas_venta
    from public.entradas as e where e.venta_id = v_venta.id;
    v_cantidad_entradas := v_cantidad_entradas + v_entradas_venta;
  end loop;

  update public.funciones
  set esta_cancelada = true
  where id = p_funcion_id;

  return jsonb_build_object(
    'funcion_id', p_funcion_id,
    'ventas_canceladas', v_cantidad_ventas,
    'entradas_canceladas', v_cantidad_entradas,
    'creditos_invitados', v_codigos
  );
end;

