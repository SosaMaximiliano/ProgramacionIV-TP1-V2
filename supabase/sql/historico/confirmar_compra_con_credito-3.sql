
DECLARE
  v_usuario_id uuid := auth.uid();
  v_es_anonimo boolean;
  v_usar_saldo boolean := coalesce(p_usar_saldo, false);
  v_codigo_cupon text := nullif(upper(btrim(coalesce(p_codigo_cupon, ''))), '');
  v_recompensa text := nullif(lower(btrim(coalesce(p_recompensa, ''))), '');

  v_cupon_id bigint;
  v_cupon_porcentaje integer := 0;
  v_descuento_porcentaje integer := 0;
  v_descuento_importe numeric(12, 2) := 0;
  v_saldo numeric(12, 2) := 0;
  v_subtotal numeric(12, 2);
  v_venta_id bigint;
  v_precio_final numeric(12, 2);
  v_credito_usado numeric(12, 2) := 0;
  v_restante numeric(12, 2);
  v_forma_pago smallint;

  v_categoria_recompensa text;
  v_porcentaje_recompensa integer := 0;
  v_importe_item_bruto numeric(12, 2);
  v_importe_item_neto numeric(12, 2);
  v_descuento_recompensa numeric(12, 2) := 0;
  v_saldo_puntos integer := 0;
  v_puntos_canje integer := 0;
  v_puntos_ganados integer := 0;
BEGIN
  IF v_usuario_id IS NULL THEN
    RAISE EXCEPTION 'Se requiere una sesión para comprar.';
  END IF;

  v_es_anonimo := coalesce(
    (auth.jwt() ->> 'is_anonymous')::boolean,
    true
  );

  IF p_forma_pago IS NOT NULL
     AND p_forma_pago NOT IN (1, 2, 3, 4, 9) THEN
    RAISE EXCEPTION 'El medio de pago no es válido.';
  END IF;

  IF v_usar_saldo AND v_es_anonimo THEN
    RAISE EXCEPTION 'El saldo a favor requiere una cuenta registrada.';
  END IF;

  IF v_codigo_cupon IS NOT NULL THEN
    IF v_es_anonimo THEN
      RAISE EXCEPTION 'El cupón requiere una cuenta registrada.';
    END IF;

    SELECT c.id, c.porcentaje
    INTO v_cupon_id, v_cupon_porcentaje
    FROM public.cupones AS c
    WHERE upper(btrim(c.codigo)) = v_codigo_cupon
      AND c.activo = true
      AND (c.vigente_desde IS NULL OR c.vigente_desde <= now())
      AND (c.vigente_hasta IS NULL OR c.vigente_hasta >= now())
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'El cupón no existe, no está activo o está fuera de vigencia.';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.cupones_usados AS cu
      WHERE cu.cupon_id = v_cupon_id
        AND cu.usuario_id = v_usuario_id
    ) THEN
      RAISE EXCEPTION 'Ya usaste este cupón.';
    END IF;
  END IF;

  IF v_usar_saldo THEN
    INSERT INTO public.credito_clientes (usuario_id, saldo)
    VALUES (v_usuario_id, 0)
    ON CONFLICT (usuario_id) DO NOTHING;

    SELECT c.saldo
    INTO v_saldo
    FROM public.credito_clientes AS c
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

  SELECT
    v.subtotal,
    v.descuento_porcentaje,
    v.descuento_importe,
    v.precio_final
  INTO
    v_subtotal,
    v_descuento_porcentaje,
    v_descuento_importe,
    v_precio_final
  FROM public.ventas AS v
  WHERE v.id = v_venta_id;

  IF v_cupon_id IS NOT NULL THEN
    v_descuento_porcentaje :=
      least(100, coalesce(v_descuento_porcentaje, 0) + v_cupon_porcentaje);

    v_descuento_importe :=
      round(v_subtotal * v_descuento_porcentaje / 100.0, 2);

    v_precio_final := v_subtotal - v_descuento_importe;
  END IF;

  IF v_recompensa IS NOT NULL THEN
    IF v_es_anonimo THEN
      RAISE EXCEPTION 'Los canjes de puntos requieren una cuenta registrada.';
    END IF;

    CASE v_recompensa
      WHEN 'entrada_50' THEN
        v_categoria_recompensa := 'entrada';
        v_porcentaje_recompensa := 50;
      WHEN 'entrada_100' THEN
        v_categoria_recompensa := 'entrada';
        v_porcentaje_recompensa := 100;
      WHEN 'combo_30' THEN
        v_categoria_recompensa := 'Combo';
        v_porcentaje_recompensa := 30;
      WHEN 'combo_50' THEN
        v_categoria_recompensa := 'Combo';
        v_porcentaje_recompensa := 50;
      ELSE
        RAISE EXCEPTION 'La recompensa seleccionada no es válida.';
    END CASE;

    IF v_categoria_recompensa = 'entrada' THEN
      SELECT (butaca.item ->> 'precio')::numeric
      INTO v_importe_item_bruto
      FROM jsonb_array_elements(p_butacas)
           WITH ORDINALITY AS butaca(item, orden)
      ORDER BY butaca.orden
      LIMIT 1;

      IF v_importe_item_bruto IS NULL OR v_importe_item_bruto <= 0 THEN
        RAISE EXCEPTION 'El canje requiere al menos una entrada con precio válido.';
      END IF;
    ELSE
      SELECT producto.precio
      INTO v_importe_item_bruto
      FROM jsonb_array_elements(coalesce(p_productos, '[]'::jsonb))
           WITH ORDINALITY AS item(datos, orden)
      JOIN public.productos AS producto
        ON producto.id = (item.datos ->> 'producto_id')
      WHERE producto.categoria = 'Combo'
        AND producto.activo = true
        AND coalesce((item.datos ->> 'cantidad')::integer, 0) > 0
      ORDER BY item.orden
      LIMIT 1;

      IF v_importe_item_bruto IS NULL OR v_importe_item_bruto <= 0 THEN
        RAISE EXCEPTION 'El canje requiere al menos un combo activo en la compra.';
      END IF;
    END IF;

    IF v_subtotal <= 0 OR v_precio_final <= 0 THEN
      RAISE EXCEPTION 'No queda importe para aplicar el canje de puntos.';
    END IF;

    -- Distribuye proporcionalmente los descuentos previos sobre el artículo.
    v_importe_item_neto :=
      round(v_importe_item_bruto * v_precio_final / v_subtotal, 2);

    v_descuento_recompensa :=
      round(v_importe_item_neto * v_porcentaje_recompensa / 100.0, 2);

    -- Cada peso de descuento cuesta 100 puntos.
    v_puntos_canje := ceil(v_descuento_recompensa * 100)::integer;

    IF v_puntos_canje <= 0 THEN
      RAISE EXCEPTION 'El importe no permite generar un canje de puntos.';
    END IF;

    SELECT pc.saldo
    INTO v_saldo_puntos
    FROM public.puntos_clientes AS pc
    WHERE pc.usuario_id = v_usuario_id
    FOR UPDATE;

    v_saldo_puntos := coalesce(v_saldo_puntos, 0);

    IF v_saldo_puntos < v_puntos_canje THEN
      RAISE EXCEPTION 'No tenés puntos suficientes para este canje. Necesitás % puntos.',
        v_puntos_canje;
    END IF;

    UPDATE public.puntos_clientes
    SET saldo = saldo - v_puntos_canje,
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
      v_venta_id,
      -v_puntos_canje,
      'canje'
    );

    v_descuento_importe :=
      coalesce(v_descuento_importe, 0) + v_descuento_recompensa;

    v_precio_final :=
      greatest(0, v_precio_final - v_descuento_recompensa);

    v_descuento_porcentaje :=
      CASE
        WHEN v_subtotal > 0
          THEN round(v_descuento_importe * 100.0 / v_subtotal)::integer
        ELSE 0
      END;
  END IF;

  UPDATE public.ventas
  SET descuento_porcentaje = v_descuento_porcentaje,
      descuento_importe = v_descuento_importe,
      precio_final = v_precio_final
  WHERE id = v_venta_id;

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
    WHEN v_restante = 0 AND v_credito_usado > 0 THEN 5
    WHEN v_restante = 0 AND p_forma_pago IS NULL THEN 9
    ELSE p_forma_pago
  END;

  UPDATE public.ventas
  SET credito_usado = v_credito_usado,
      forma_pago = v_forma_pago
  WHERE id = v_venta_id;

  IF v_cupon_id IS NOT NULL THEN
    INSERT INTO public.cupones_usados (cupon_id, usuario_id, venta_id)
    VALUES (v_cupon_id, v_usuario_id, v_venta_id);
  END IF;

  IF NOT v_es_anonimo THEN
    v_puntos_ganados := floor(v_precio_final)::integer;

    IF v_puntos_ganados > 0 THEN
      INSERT INTO public.puntos_clientes (usuario_id, saldo)
      VALUES (v_usuario_id, v_puntos_ganados)
      ON CONFLICT (usuario_id)
      DO UPDATE SET
        saldo = public.puntos_clientes.saldo + EXCLUDED.saldo,
        actualizado_en = now();

      INSERT INTO public.movimientos_puntos (
        usuario_id,
        venta_id,
        puntos,
        tipo
      )
      VALUES (
        v_usuario_id,
        v_venta_id,
        v_puntos_ganados,
        'compra'
      );
    END IF;
  END IF;

  RETURN v_venta_id;
END;

