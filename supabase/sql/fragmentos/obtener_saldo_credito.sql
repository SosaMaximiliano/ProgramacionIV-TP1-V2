
  select coalesce((
    select c.saldo
    from public.credito_clientes c
    where c.usuario_id = auth.uid()
  ), 0)::numeric;

