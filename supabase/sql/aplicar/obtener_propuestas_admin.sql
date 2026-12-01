-- Devuelve las propuestas con el nombre del autor sin exponer perfiles completos.
-- Ejecutar completo en Supabase SQL Editor.

create or replace function public.obtener_propuestas_admin()
returns table (
  id bigint,
  usuario_id uuid,
  nombre_usuario text,
  titulo text,
  descripcion text,
  motivo text,
  estado text,
  creado_en timestamptz
)
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if auth.uid() is null or not exists (
    select 1
    from public.profiles as administrador
    where administrador.id = auth.uid()
      and administrador.rol = 'administrador'
  ) then
    raise exception 'Solo un administrador puede consultar las propuestas.'
      using errcode = '42501';
  end if;

  return query
  select
    propuesta.id,
    propuesta.usuario_id,
    coalesce(
      nullif(btrim(concat_ws(' ', perfil.nombre, perfil.apellido)), ''),
      'Usuario'
    )::text as nombre_usuario,
    propuesta.titulo,
    propuesta.descripcion,
    propuesta.motivo,
    propuesta.estado::text,
    propuesta.creado_en
  from public.propuestas_peliculas as propuesta
  left join public.profiles as perfil on perfil.id = propuesta.usuario_id
  order by propuesta.creado_en desc;
end;
$function$;

revoke all on function public.obtener_propuestas_admin() from public, anon;
grant execute on function public.obtener_propuestas_admin() to authenticated;

notify pgrst, 'reload schema';
