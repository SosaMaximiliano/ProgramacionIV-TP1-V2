
DECLARE
  v_usuario_id uuid := auth.uid();
  v_es_anonimo boolean;
  v_precio_base numeric(12, 2);
  v_fecha_funcion date;
  v_fecha_estreno date;
  v_preventa_desde date;
  v_preventa_hasta date;
  v_fecha_compra date :=
    (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date;
  v_factor_preventa numeric(4, 2) := 1;
  v_subtotal_entradas numeric(12, 2);
  v_subtotal_productos numeric(12, 2);
  v_subtotal numeric(12, 2);
  v_descuento_porcentaje integer := 0;
  v_descuento_importe numeric(12, 2) := 0;
  v_precio_final numeric(12, 2);
  v_fecha_nacimiento date;
  v_venta_id bigint;
BEGIN
  IF v_usuario_id IS NULL THEN
    RAISE EXCEPTION 'Se requiere una sesión para comprar.';
  END IF;

  IF jsonb_typeof(p_butacas) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_butacas) = 0 THEN
    RAISE EXCEPTION 'La compra debe incluir al menos una butaca.';
  END IF;

  IF p_forma_pago IS NULL
     OR p_forma_pago NOT IN (1, 2, 3, 4, 5, 9) THEN
    RAISE EXCEPTION 'El medio de pago no es válido.';
  END IF;

  p_productos := coalesce(p_productos, '[]'::jsonb);

  IF jsonb_typeof(p_productos) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'El detalle de productos debe ser un array.';
  END IF;

  SELECT
    f.precio_entrada,
    f.fecha,
    p.fecha_estreno,
    p.preventa_desde,
    p.preventa_hasta
  INTO
    v_precio_base,
    v_fecha_funcion,
    v_fecha_estreno,
    v_preventa_desde,
    v_preventa_hasta
  FROM public.funciones AS f
  JOIN public.peliculas AS p ON p.id = f.pelicula_id
  WHERE f.id = p_funcion_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La función o su película no existen.';
  END IF;

  IF v_fecha_funcion < v_fecha_estreno THEN
    RAISE EXCEPTION 'La función no puede ser anterior al estreno de la película.';
  END IF;

  IF (v_preventa_desde IS NULL) <> (v_preventa_hasta IS NULL)
     OR (v_preventa_desde IS NOT NULL AND v_preventa_desde > v_preventa_hasta)
     OR (v_preventa_hasta IS NOT NULL AND v_preventa_hasta > v_fecha_estreno) THEN
    RAISE EXCEPTION 'El período de preventa de la película no es válido.';
  END IF;

  IF v_preventa_desde IS NOT NULL
     AND v_fecha_compra BETWEEN v_preventa_desde AND v_preventa_hasta THEN
    v_factor_preventa := 0.90;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_butacas)
      AS b(fila text, asiento integer, precio numeric)
    WHERE b.fila IS NULL
       OR b.asiento IS NULL
       OR b.fila NOT IN (
         'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I',
         'J/K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T'
       )
       OR b.asiento < 1
       OR b.asiento > CASE WHEN b.fila = 'J/K' THEN 14 ELSE 28 END
  ) THEN
    RAISE EXCEPTION 'La selección contiene una butaca inválida.';
  END IF;

  IF EXISTS (
    SELECT b.fila, b.asiento
    FROM jsonb_to_recordset(p_butacas)
      AS b(fila text, asiento integer, precio numeric)
    GROUP BY b.fila, b.asiento
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'La selección contiene butacas repetidas.';
  END IF;

  -- El precio VIP respeta el recargo actual de $2000.
  -- El precio enviado por Angular debe coincidir con el calculado acá.
  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_butacas)
      AS b(fila text, asiento integer, precio numeric)
    WHERE b.precio IS NULL
       OR round(b.precio, 2) <> round(
         (
           v_precio_base
           + CASE WHEN b.fila IN ('R', 'S', 'T') THEN 2000 ELSE 0 END
         ) * v_factor_preventa,
         2
       )
  ) THEN
    RAISE EXCEPTION
      'El precio de una entrada cambió. Volvé al mapa de butacas y revisá la compra.';
  END IF;

  SELECT coalesce(sum(round(
    (
      v_precio_base
      + CASE WHEN b.fila IN ('R', 'S', 'T') THEN 2000 ELSE 0 END
    ) * v_factor_preventa,
    2
  )), 0)
  INTO v_subtotal_entradas
  FROM jsonb_to_recordset(p_butacas)
    AS b(fila text, asiento integer, precio numeric);

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_productos)
      AS item(producto_id text, cantidad integer, precio_unitario numeric)
    LEFT JOIN public.productos AS p ON p.id = item.producto_id
    WHERE item.producto_id IS NULL
       OR item.cantidad IS NULL
       OR item.cantidad <= 0
       OR p.id IS NULL
       OR NOT p.activo
  ) THEN
    RAISE EXCEPTION 'Hay un producto inválido o inactivo en el carrito.';
  END IF;

  SELECT coalesce(sum(p.precio * item.cantidad), 0)
  INTO v_subtotal_productos
  FROM jsonb_to_recordset(p_productos)
    AS item(producto_id text, cantidad integer, precio_unitario numeric)
  JOIN public.productos AS p ON p.id = item.producto_id;

  v_subtotal := v_subtotal_entradas + v_subtotal_productos;

  v_es_anonimo := coalesce(
    (auth.jwt() ->> 'is_anonymous')::boolean,
    true
  );

  IF NOT v_es_anonimo THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.ventas AS v
      WHERE v.cliente_id = v_usuario_id
        AND v.esta_pagado = true
        AND v.esta_cancelada = false
    ) THEN
      v_descuento_porcentaje := v_descuento_porcentaje + 20;
    END IF;

    SELECT p.fecha_nacimiento
    INTO v_fecha_nacimiento
    FROM public.profiles AS p
    WHERE p.id = v_usuario_id;

    IF v_fecha_nacimiento IS NOT NULL
       AND v_fecha_nacimiento < (current_date - interval '50 years')::date THEN
      v_descuento_porcentaje := v_descuento_porcentaje + 10;
    END IF;
  END IF;

  v_descuento_importe :=
    round(v_subtotal * v_descuento_porcentaje / 100.0, 2);
  v_precio_final := v_subtotal - v_descuento_importe;

  INSERT INTO public.ventas (
    cliente_id,
    fecha_venta,
    subtotal,
    precio_final,
    forma_pago,
    esta_pagado,
    esta_cancelada,
    descuento_porcentaje,
    descuento_importe
  )
  VALUES (
    v_usuario_id,
    now(),
    v_subtotal,
    v_precio_final,
    p_forma_pago,
    true,
    false,
    v_descuento_porcentaje,
    v_descuento_importe
  )
  RETURNING id INTO v_venta_id;

  INSERT INTO public.entradas (
    venta_id, funcion_id, fila, asiento, precio, estado_entrada
  )
  SELECT
    v_venta_id,
    p_funcion_id,
    b.fila,
    b.asiento,
    round(
      (
        v_precio_base
        + CASE WHEN b.fila IN ('R', 'S', 'T') THEN 2000 ELSE 0 END
      ) * v_factor_preventa,
      2
    ),
    'emitida'
  FROM jsonb_to_recordset(p_butacas)
    AS b(fila text, asiento integer, precio numeric);

  IF jsonb_array_length(p_productos) > 0 THEN
    INSERT INTO public.detalle_venta (
      venta_id, producto_id, cantidad, precio_unitario
    )
    SELECT
      v_venta_id,
      p.id,
      item.cantidad,
      p.precio
    FROM jsonb_to_recordset(p_productos)
      AS item(producto_id text, cantidad integer, precio_unitario numeric)
    JOIN public.productos AS p ON p.id = item.producto_id;
  END IF;

  RETURN v_venta_id;
END;

