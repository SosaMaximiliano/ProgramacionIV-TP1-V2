
DECLARE
  v_usuario_id uuid := auth.uid();
  v_es_anonimo boolean;
  v_usar_saldo boolean := coalesce(p_usar_saldo, false);
  v_saldo numeric(12, 2) := 0;
  v_venta_id bigint;
  v_precio_final numeric(12, 2);
  v_credito_usado numeric(12, 2) := 0;
  v_restante numeric(12, 2);
  v_forma_pago smallint;
BEGIN
  IF v_usuario_id IS NULL THEN
    RAISE EXCEPTION 'Se requiere una sesión para comprar.';
  END IF;

  v_es_anonimo := coalesce(
    (auth.jwt() ->> 'is_anonymous')::boolean,
    true
  );

  IF p_forma_pago IS NOT NULL AND p_forma_pago NOT IN (1, 2, 3, 4, 9) THEN
    RAISE EXCEPTION 'El medio de pago no es válido.';
  END IF;

  IF p_forma_pago IS NULL AND NOT v_usar_saldo THEN
    RAISE EXCEPTION 'Seleccioná un medio de pago.';
  END IF;

  IF v_usar_saldo AND v_es_anonimo THEN
    RAISE EXCEPTION 'El saldo a favor requiere una cuenta registrada.';
  END IF;

  IF v_usar_saldo THEN
    INSERT INTO public.credito_clientes (usuario_id, saldo)
    VALUES (v_usuario_id, 0)
    ON CONFLICT (usuario_id) DO NOTHING;

    SELECT c.saldo
    INTO v_saldo
    FROM public.credito_clientes c
    WHERE c.usuario_id = v_usuario_id
    FOR UPDATE;
  END IF;

  v_venta_id := public.confirmar_compra(
    p_funcion_id,
    p_butacas,
    p_productos,
    coalesce(p_forma_pago, 5::smallint),
    p_total
  );

  SELECT v.precio_final
  INTO v_precio_final
  FROM public.ventas v
  WHERE v.id = v_venta_id;

  IF v_usar_saldo THEN
    v_credito_usado := least(v_saldo, v_precio_final);
  END IF;

  v_restante := v_precio_final - v_credito_usado;

  IF v_restante > 0 AND p_forma_pago IS NULL THEN
    RAISE EXCEPTION
      'El saldo no cubre el total. Seleccioná otro medio para pagar la diferencia.';
  END IF;

  IF v_credito_usado > 0 THEN
    UPDATE public.credito_clientes
    SET saldo = saldo - v_credito_usado,
        actualizado_en = now()
    WHERE usuario_id = v_usuario_id;
  END IF;

  v_forma_pago := CASE
    WHEN v_restante = 0 THEN 5
    ELSE p_forma_pago
  END;

  UPDATE public.ventas
  SET credito_usado = v_credito_usado,
      forma_pago = v_forma_pago
  WHERE id = v_venta_id;

  RETURN v_venta_id;
END;

