-- Cancelación de una compra propia, para clientes registrados e invitados.
-- Ejecutar en Supabase SQL Editor después de tener creada la tabla creditos_invitados
-- y las columnas email_contacto / codigo_credito_invitado en public.ventas.

alter table public.correos_simulados
  drop constraint if exists correos_simulados_tipo_check;

alter table public.correos_simulados
  add constraint correos_simulados_tipo_check
  check (tipo in ('comprobante', 'cancelacion_funcion', 'cancelacion_compra'));

create or replace function public.cancelar_compra(p_venta_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_usuario_id uuid := auth.uid();
  v_es_invitado boolean;
  v_venta public.ventas%rowtype;
  v_email text;
  v_inicio_funcion timestamptz;
  v_cantidad_entradas integer;
  v_funciones integer;
  v_credito numeric(12, 2);
  v_saldo numeric(12, 2);
  v_codigo text;
  v_puntos_ganados integer := 0;
begin
  if v_usuario_id is null then
    raise exception 'Necesitás una sesión para cancelar esta compra.' using errcode = '42501';
  end if;

  v_es_invitado := coalesce((auth.jwt() ->> 'is_anonymous')::boolean, true);

  -- La venta solo puede cancelarla la misma sesión que la creó, incluso para invitados.
  select v.* into v_venta
  from public.ventas as v
  where v.id = p_venta_id
    and v.cliente_id = v_usuario_id
  for update;

  if not found then
    raise exception 'No se encontró una compra de esta sesión.' using errcode = 'P0002';
  end if;

  if not v_venta.esta_pagado or v_venta.esta_cancelada then
    raise exception 'La compra no está pagada o ya fue cancelada.' using errcode = '22023';
  end if;

  if v_venta.candy_retirado then
    raise exception 'No se puede cancelar: los productos de Candy Bar ya fueron retirados.'
      using errcode = '22023';
  end if;

  perform 1
  from public.entradas as e
  where e.venta_id = p_venta_id
  order by e.id
  for update;

  select
    count(*)::integer,
    count(distinct e.funcion_id)::integer,
    min((f.fecha::date + f.hora::time) at time zone 'America/Argentina/Buenos_Aires')
  into v_cantidad_entradas, v_funciones, v_inicio_funcion
  from public.entradas as e
  join public.funciones as f on f.id = e.funcion_id
  where e.venta_id = p_venta_id;

  if v_cantidad_entradas = 0 then
    raise exception 'La compra no tiene entradas asociadas.' using errcode = '22023';
  end if;

  if v_funciones <> 1 then
    raise exception 'La compra contiene entradas de más de una función.' using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.entradas as e
    where e.venta_id = p_venta_id
      and e.estado_entrada <> 'emitida'
  ) then
    raise exception 'No se puede cancelar: alguna entrada ya fue utilizada o no está emitida.'
      using errcode = '22023';
  end if;

  if v_inicio_funcion is null or v_inicio_funcion <= now() + interval '2 hours' then
    raise exception 'La compra solo se puede cancelar hasta 2 horas antes de la función.'
      using errcode = '22023';
  end if;

  -- Se devuelve el total elegible de la compra, incluyendo Candy Bar y el importe
  -- que originalmente se hubiera cubierto con crédito o un código de canje.
  v_credito := greatest(
    0,
    coalesce(v_venta.subtotal, 0) - coalesce(v_venta.descuento_importe, 0)
  );

  if v_es_invitado then
    -- Usa el contacto de la venta y, si faltara, el destinatario del comprobante simulado.
    v_email := coalesce(
      nullif(lower(btrim(coalesce(v_venta.email_contacto, ''))), ''),
      (
        select nullif(lower(btrim(coalesce(cs.destinatario, ''))), '')
        from public.correos_simulados as cs
        where cs.venta_id = v_venta.id
          and cs.tipo = 'comprobante'
          and nullif(btrim(coalesce(cs.destinatario, '')), '') is not null
        limit 1
      )
    );

    if v_email is null or position('@' in v_email) = 0 then
      raise exception 'La compra de invitado no tiene un correo válido para registrar la devolución.'
        using errcode = '22023';
    end if;

    -- El invitado recibe un código individual que luego puede aplicar a otra compra.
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
      v_venta.id, v_codigo, v_credito, 'disponible', now()
    );

    insert into public.correos_simulados (
      venta_id, funcion_id, destinatario, tipo, asunto, contenido
    )
    select
      v_venta.id,
      e.funcion_id,
      v_email,
      'cancelacion_compra',
      'Se canceló tu compra de cine',
      jsonb_build_object(
        'venta_id', v_venta.id,
        'credito_acreditado', v_credito,
        'codigo_canje', v_codigo,
        'mensaje', 'La compra fue cancelada. Usá este código para aplicar el crédito a otra compra.'
      )
    from public.entradas as e
    where e.venta_id = v_venta.id
    group by e.funcion_id;
  else
    insert into public.credito_clientes (usuario_id, saldo)
    values (v_usuario_id, 0)
    on conflict (usuario_id) do nothing;

    update public.credito_clientes
    set saldo = saldo + v_credito,
        actualizado_en = now()
    where usuario_id = v_usuario_id
    returning saldo into v_saldo;

    -- Revierte los puntos ganados en la compra cancelada.
    select coalesce(mp.puntos, 0)::integer
    into v_puntos_ganados
    from public.movimientos_puntos as mp
    where mp.venta_id = p_venta_id
      and mp.usuario_id = v_usuario_id
      and mp.tipo = 'compra'
    for update;

    v_puntos_ganados := coalesce(v_puntos_ganados, 0);

    if v_puntos_ganados > 0 then
      update public.puntos_clientes
      set saldo = saldo - v_puntos_ganados,
          actualizado_en = now()
      where usuario_id = v_usuario_id
        and saldo >= v_puntos_ganados;

      if not found then
        raise exception 'No se puede cancelar: los puntos ganados en esta compra ya fueron utilizados.'
          using errcode = '22023';
      end if;

      insert into public.movimientos_puntos (usuario_id, venta_id, puntos, tipo)
      values (v_usuario_id, p_venta_id, -v_puntos_ganados, 'cancelacion');
    end if;

    delete from public.cupones_usados as cu
    where cu.venta_id = p_venta_id
      and cu.usuario_id = v_usuario_id;
  end if;

  update public.entradas
  set estado_entrada = 'cancelada'
  where venta_id = p_venta_id;

  update public.ventas
  set esta_cancelada = true
  where id = p_venta_id;

  return jsonb_build_object(
    'credito_acreditado', v_credito,
    'saldo_credito', v_saldo,
    'codigo_canje', v_codigo,
    'es_invitado', v_es_invitado
  );
end;
$function$;

revoke all on function public.cancelar_compra(bigint) from public, anon;
grant execute on function public.cancelar_compra(bigint) to authenticated;
