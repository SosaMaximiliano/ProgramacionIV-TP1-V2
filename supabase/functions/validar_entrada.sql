
DECLARE
  v_entrada public.entradas%rowtype;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.rol IN ('empleado', 'administrador')
  ) THEN
    RAISE EXCEPTION 'Solo empleados y administradores pueden validar entradas.'
      USING errcode = '42501';
  END IF;

  UPDATE public.entradas e
  SET estado_entrada = 'utilizada'
  WHERE e.id = p_entrada_id
    AND e.estado_entrada = 'emitida'
    AND EXISTS (
      SELECT 1
      FROM public.ventas v
      WHERE v.id = e.venta_id
        AND v.esta_pagado = true
        AND v.esta_cancelada = false
    )
  RETURNING e.* INTO v_entrada;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'La entrada no existe, ya fue utilizada, no está emitida o su venta no está pagada o fue cancelada.'
      USING errcode = 'P0002';
  END IF;

  RETURN v_entrada;
END;

