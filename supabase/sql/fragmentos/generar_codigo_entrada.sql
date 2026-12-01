
  SELECT upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

