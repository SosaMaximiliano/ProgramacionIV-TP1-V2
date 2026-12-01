
declare
  v_rol_actual text;
begin
  if auth.uid() is null or not exists (
    select 1
    from public.profiles as administrador
    where administrador.id = auth.uid()
      and administrador.rol = 'administrador'
  ) then
    raise exception 'Solo un administrador puede cambiar roles.'
      using errcode = '42501';
  end if;

  if p_rol is null or p_rol not in ('usuario', 'empleado', 'administrador') then
    raise exception 'El rol indicado no es válido.' using errcode = '22023';
  end if;

  if p_usuario_id = auth.uid() then
    raise exception 'No podés cambiar tu propio rol desde esta pantalla.'
      using errcode = '22023';
  end if;

  select p.rol into v_rol_actual
  from public.profiles as p
  where p.id = p_usuario_id
  for update;

  if not found then
    raise exception 'No se encontró el usuario.' using errcode = 'P0002';
  end if;

  if v_rol_actual = 'administrador'
     and p_rol <> 'administrador'
     and (select count(*) from public.profiles as p where p.rol = 'administrador') <= 1 then
    raise exception 'No se puede quitar el rol al último administrador.'
      using errcode = '22023';
  end if;

  update public.profiles
  set rol = p_rol
  where id = p_usuario_id;
end;

