# Scripts SQL de Supabase

Esta carpeta organiza los scripts SQL del proyecto. Supabase CLI reserva `supabase/functions/` para Edge Functions; por eso el código SQL quedó separado en `supabase/sql/`. La administración actual de usuarios usa RPC de PostgreSQL; el directorio `supabase/functions/crear-usuario/` no contiene código fuente en este repositorio.

## Carpetas

### `aplicar/`

Scripts completos destinados a ejecutarse en el **SQL Editor de Supabase**. No los ejecutes todos a ciegas: algunos dependen de tablas, columnas o funciones que ya existen en la base.

| Archivo | Propósito / requisito principal |
| --- | --- |
| `propuestas_peliculas.sql` | Tabla, permisos y políticas RLS de propuestas. |
| `obtener_propuestas_admin.sql` | RPC segura para listar propuestas con el nombre del autor. Requiere la tabla de propuestas y `profiles`. |
| `gestion_roles.sql` | RPC y permisos para consultar usuarios y asignar roles existentes. Requiere `profiles` y sus roles. |
| `retiro_candy_bar.sql` | Columnas, funciones y políticas para los códigos de retiro. Requiere ventas y detalle de productos. |
| `cancelacion_funcion_cine.sql` | Cancelación administrativa de función, créditos/correos simulados y protección de entradas. Requiere las tablas relacionadas. |
| `cancelar_compra_registrado_o_invitado.sql` | RPC de cancelación individual para cuentas registradas o invitadas. Requiere las columnas y tablas de crédito usadas por la aplicación. |
| `obtener_butacas_ocupadas.sql` | RPC que devuelve butacas emitidas o utilizadas en ventas pagadas no canceladas. |
| `validar_entrada_ventana_horaria.sql` | Validación atómica de entradas y control de horario. |
| `reporte_facturacion.sql` | RPC del reporte diario para administradores. |
| `rpc_confirmar_compra_con_email_y_canje.sql` | Firma de la RPC usada por Angular. Elimina sobrecargas anteriores de esa RPC y requiere que sus funciones internas estén instaladas. Revisá la firma antes de ejecutarla. |

Los nombres de las funciones internas de compra (`confirmar_compra` y `confirmar_compra_con_credito`) aparecen como fragmentos, no como un conjunto autocontenido de migraciones. Para reconstruir Supabase desde cero hay que recuperar las definiciones vigentes desde la base y preparar un esquema/migraciones completos.

### `fragmentos/`

Bloques de cuerpo, triggers o expresiones pensados para pegar dentro de una función existente. **No son scripts SQL completos**: no necesariamente incluyen `CREATE FUNCTION`, firma, permisos o delimitadores. Incluye auxiliares de productos, perfiles, cupones, reportes y retiro de Candy Bar.

### `historico/`

Versiones anteriores y duplicadas de funciones. Se conservan como referencia para entender la evolución del proyecto; **no deben ejecutarse sobre la base actual** sin compararlas con la definición instalada.

### `pruebas/`

`limpiar_ventas_prueba_y_bloquear_butacas.sql` es una operación puntual que borra ventas de prueba concretas y crea un índice. Tiene guardas para detenerse si los datos ya no coinciden. **No es una instalación ni una migración general; no lo vuelvas a ejecutar para preparar otra sala.**

## Consultar la definición realmente instalada

Las consultas y scripts locales no garantizan que la base remota tenga la misma versión. Para inspeccionar una función en SQL Editor:

```sql
SELECT pg_get_functiondef(p.oid)
FROM pg_proc AS p
JOIN pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'nombre_de_la_funcion';
```

Si existen varias sobrecargas con el mismo nombre, la consulta devuelve varias definiciones. Revisá los argumentos antes de cambiar o eliminar una.

Los scripts de esta carpeta son una organización del material disponible, no un volcado completo de la base ni un sistema de migraciones versionadas. Respaldá los datos y confirmá el estado remoto antes de aplicar operaciones destructivas o `DROP FUNCTION`.
