
begin
  perform 1
  from public.funciones as f
  where f.id = new.funcion_id and f.esta_cancelada = false
  for key share;

  if not found then
    raise exception 'La función está cancelada o no existe; no se pueden emitir entradas.'
      using errcode = '22023';
  end if;
  return new;
end;

