
begin
  if new.esta_cancelada and not old.esta_cancelada and old.candy_retirado then
    raise exception 'No se puede cancelar una compra después de retirar el Candy Bar.'
      using errcode = '22023';
  end if;
  return new;
end;

