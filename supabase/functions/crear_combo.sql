
declare
  v_usuario_id uuid := auth.uid();
  v_combo_id text;
begin
  if v_usuario_id is null
     or not exists (
       select 1
       from public.profiles p
       where p.id = v_usuario_id
         and p.rol = 'administrador'
     ) then
    raise exception 'Solo un administrador puede crear combos.'
      using errcode = '42501';
  end if;

  if nullif(btrim(p_nombre), '') is null or p_precio is null or p_precio < 0 then
    raise exception 'Ingresá un nombre y un precio válido para el combo.'
      using errcode = '22023';
  end if;

  if p_componentes is null
     or jsonb_typeof(p_componentes) is distinct from 'array'
     or jsonb_array_length(p_componentes) = 0 then
    raise exception 'El combo debe incluir al menos un producto.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_componentes) as c(producto_id text, cantidad integer)
    where c.producto_id is null or c.cantidad is null or c.cantidad < 1
  ) then
    raise exception 'Cada componente debe tener producto y cantidad mayor a cero.'
      using errcode = '22023';
  end if;

  if exists (
    select c.producto_id
    from jsonb_to_recordset(p_componentes) as c(producto_id text, cantidad integer)
    group by c.producto_id
    having count(*) > 1
  ) then
    raise exception 'No repitas un producto: sumá su cantidad en una sola fila.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_componentes) as c(producto_id text, cantidad integer)
    left join public.productos p on p.id = c.producto_id
    where p.id is null
       or not p.activo
       or lower(btrim(p.categoria)) = 'combo'
  ) then
    raise exception 'Los componentes deben ser productos individuales activos.'
      using errcode = '22023';
  end if;

  insert into public.productos (nombre, precio, categoria, activo)
  values (btrim(p_nombre), p_precio, 'Combo', true)
  returning id into v_combo_id;

  insert into public.combo_componentes (combo_id, producto_id, cantidad)
  select v_combo_id, c.producto_id, c.cantidad
  from jsonb_to_recordset(p_componentes) as c(producto_id text, cantidad integer);

  return v_combo_id;
end;

