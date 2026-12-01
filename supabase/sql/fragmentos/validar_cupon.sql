
DECLARE
  v_usuario_id uuid := auth.uid();
  v_es_anonimo boolean;
  v_cupon public.cupones%rowtype;
BEGIN
  IF v_usuario_id IS NULL THEN
    RAISE EXCEPTION 'Iniciá sesión para usar un cupón.';
  END IF;

  v_es_anonimo := coalesce(
    (auth.jwt() ->> 'is_anonymous')::boolean,
    true
  );

  IF v_es_anonimo THEN
    RAISE EXCEPTION 'Los cupones son para usuarios registrados.';
  END IF;

  IF p_codigo IS NULL OR btrim(p_codigo) = '' THEN
    RAISE EXCEPTION 'Ingresá un código de cupón.';
  END IF;

  SELECT c.*
  INTO v_cupon
  FROM public.cupones c
  WHERE upper(btrim(c.codigo)) = upper(btrim(p_codigo))
    AND c.activo = true
    AND c.vigente_desde <= current_date
    AND (c.vigente_hasta IS NULL OR c.vigente_hasta >= current_date);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'El cupón no existe o no está vigente.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.cupones_usados u
    WHERE u.cupon_id = v_cupon.id
      AND u.usuario_id = v_usuario_id
  ) THEN
    RAISE EXCEPTION 'Ya usaste este cupón.';
  END IF;

  RETURN jsonb_build_object(
    'id', v_cupon.id,
    'codigo', v_cupon.codigo,
    'descripcion', v_cupon.descripcion,
    'porcentaje', v_cupon.porcentaje
  );
END;

