
declare
  v_categoria_combo text;
  v_categoria_producto text;
begin
  select lower(btrim(p.categoria))
  into v_categoria_combo
  from public.productos p
  where p.id = new.combo_id;

  if v_categoria_combo is distinct from 'combo' then
    raise exception 'El producto indicado como combo debe tener categoría Combo.';
  end if;

  select lower(btrim(p.categoria))
  into v_categoria_producto
  from public.productos p
  where p.id = new.producto_id;

  if v_categoria_producto = 'combo' then
    raise exception 'Un combo solo puede contener productos individuales.';
  end if;

  return new;
end;

