
DECLARE
  v_usuario_id uuid := auth.uid();
  v_venta public.ventas%rowtype;
  v_inicio_funcion timestamptz;
  v_cantidad_entradas integer;
  v_funciones integer;
  v_credito numeric(12, 2);
  v_saldo numeric(12, 2);
  v_puntos_ganados integer := 0;
BEGIN
  IF v_usuario_id IS NULL
     OR coalesce((auth.jwt() ->> 'is_anonymous')::boolean, true) THEN
    RAISE EXCEPTION 'La cancelación está disponible para clientes registrados.'
      USING errcode = '42501';
  END IF;

  SELECT v.* INTO v_venta
  FROM public.ventas AS v
  WHERE v.id = p_venta_id
    AND v.cliente_id = v_usuario_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No se encontró la compra.' USING errcode = 'P0002';
  END IF;

  IF NOT v_venta.esta_pagado OR v_venta.esta_cancelada THEN
    RAISE EXCEPTION 'La compra no está pagada o ya fue cancelada.'
      USING errcode = '22023';
  END IF;

  PERFORM 1
  FROM public.entradas AS e
  WHERE e.venta_id = p_venta_id
  FOR UPDATE;

  SELECT
    count(*)::integer,
    count(DISTINCT e.funcion_id)::integer,
    min(
      (f.fecha::date + f.hora::time)
      AT TIME ZONE 'America/Argentina/Buenos_Aires'
    )
  INTO v_cantidad_entradas, v_funciones, v_inicio_funcion
  FROM public.entradas AS e
  JOIN public.funciones AS f ON f.id = e.funcion_id
  WHERE e.venta_id = p_venta_id;

  IF v_cantidad_entradas = 0 THEN
    RAISE EXCEPTION 'La compra no tiene entradas asociadas.' USING errcode = '22023';
  END IF;

  IF v_funciones <> 1 THEN
    RAISE EXCEPTION 'La compra contiene entradas de más de una función.'
      USING errcode = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.entradas AS e
    WHERE e.venta_id = p_venta_id
      AND e.estado_entrada <> 'emitida'
  ) THEN
    RAISE EXCEPTION 'La compra contiene entradas que ya no se pueden cancelar.'
      USING errcode = '22023';
  END IF;

  IF v_inicio_funcion IS NULL
     OR v_inicio_funcion <= now() + interval '2 hours' THEN
    RAISE EXCEPTION 'La compra solo se puede cancelar hasta 2 horas antes de la función.'
      USING errcode = '22023';
  END IF;

  INSERT INTO public.credito_clientes (usuario_id, saldo)
  VALUES (v_usuario_id, 0)
  ON CONFLICT (usuario_id) DO NOTHING;

  SELECT c.saldo INTO v_saldo
  FROM public.credito_clientes AS c
  WHERE c.usuario_id = v_usuario_id
  FOR UPDATE;

  -- Devuelve a crédito el importe completo, incluso el que se pagó con crédito.
  v_credito := v_venta.subtotal - coalesce(v_venta.descuento_importe, 0);

  UPDATE public.credito_clientes
  SET saldo = saldo + v_credito,
      actualizado_en = now()
  WHERE usuario_id = v_usuario_id
  RETURNING saldo INTO v_saldo;

  UPDATE public.entradas
  SET estado_entrada = 'cancelada'
  WHERE venta_id = p_venta_id;

  UPDATE public.ventas
  SET esta_cancelada = true
  WHERE id = p_venta_id;

  -- Al cancelar, el usuario puede volver a usar el cupón asociado a esta venta.
  DELETE FROM public.cupones_usados
  WHERE venta_id = p_venta_id
    AND usuario_id = v_usuario_id;

  -- Busca los puntos que se acreditaron originalmente por esta compra.
  SELECT mp.puntos
  INTO v_puntos_ganados
  FROM public.movimientos_puntos AS mp
  WHERE mp.venta_id = p_venta_id
    AND mp.usuario_id = v_usuario_id
    AND mp.tipo = 'compra'
  FOR UPDATE;

  v_puntos_ganados := coalesce(v_puntos_ganados, 0);

  IF v_puntos_ganados > 0 THEN
    UPDATE public.puntos_clientes
    SET saldo = saldo - v_puntos_ganados,
        actualizado_en = now()
    WHERE usuario_id = v_usuario_id;

    INSERT INTO public.movimientos_puntos (
      usuario_id,
      venta_id,
      puntos,
      tipo
    )
    VALUES (
      v_usuario_id,
      p_venta_id,
      -v_puntos_ganados,
      'cancelacion'
    );
  END IF;

  RETURN jsonb_build_object(
    'credito_acreditado', v_credito,
    'saldo_credito', v_saldo
  );
END;

