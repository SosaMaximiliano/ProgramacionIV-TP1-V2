
begin
  if auth.uid() is null or not exists (
    select 1
    from public.profiles as administrador
    where administrador.id = auth.uid()
      and administrador.rol = 'administrador'
  ) then
    raise exception 'Solo un administrador puede consultar los usuarios.'
      using errcode = '42501';
  end if;

  return query
  select p.id, p.email, p.nombre, p.apellido, p.rol
  from public.profiles as p
  order by p.apellido, p.nombre, p.email;
end;

