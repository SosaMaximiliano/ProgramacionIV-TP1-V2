
DECLARE
  v_sala_id bigint;
  v_inicio_nuevo timestamp without time zone;
  v_fin_nuevo timestamp without time zone;
BEGIN
  -- Serializa altas y modificaciones de funciones en una misma sala.
  SELECT s.id
  INTO v_sala_id
  FROM public.salas s
  WHERE s.id = NEW.sala_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La sala indicada no existe.';
  END IF;

  SELECT
    NEW.fecha + NEW.hora,
    NEW.fecha + NEW.hora
      + make_interval(mins => p.duracion + 30)
  INTO v_inicio_nuevo, v_fin_nuevo
  FROM public.peliculas p
  WHERE p.id = NEW.pelicula_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La película indicada no existe.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.funciones f
    JOIN public.peliculas p_existente ON p_existente.id = f.pelicula_id
    WHERE f.sala_id = NEW.sala_id
      AND f.id IS DISTINCT FROM NEW.id
      AND f.fecha + f.hora < v_fin_nuevo
      AND NEW.fecha + NEW.hora
          < f.fecha + f.hora + make_interval(mins => p_existente.duracion + 30)
  ) THEN
    RAISE EXCEPTION
      'El horario se superpone con otra función o no deja 30 minutos de intervalo en esa sala.';
  END IF;

  RETURN NEW;
END;

