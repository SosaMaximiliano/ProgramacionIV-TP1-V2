
begin
  if lower(btrim(new.categoria)) = 'combo'
     and lower(btrim(old.categoria)) <> 'combo'
     and exists (
       select 1 from public.combo_componentes cc
       where cc.producto_id = old.id
     ) then
    raise exception 'No se puede convertir en combo un producto que ya integra otros combos.';
  end if;

  if lower(btrim(new.categoria)) <> 'combo'
     and lower(btrim(old.categoria)) = 'combo'
     and exists (
       select 1 from public.combo_componentes cc
       where cc.combo_id = old.id
     ) then
    raise exception 'Quitá primero los componentes antes de cambiar la categoría del combo.';
  end if;

  return new;
end;

