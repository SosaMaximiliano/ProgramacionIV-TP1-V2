# Cinéfila — sistema de gestión de cine

Aplicación web para consultar películas y funciones, comprar entradas y productos del Candy Bar, y administrar la operación de un cine. Es un trabajo práctico de Programación IV desarrollado con Angular 22, Supabase y Firebase Hosting.

## Estado y alcance

La aplicación cubre el flujo de catálogo, selección de butacas, compra simulada, emisión de entradas y operaciones básicas de administración. La base de datos y sus políticas se alojan en Supabase; el frontend se publica en Firebase Hosting.

El pago es una simulación: no se procesan tarjetas ni transferencias reales. Los correos son registros simulados en la base; no se envían a una casilla real. El comprobante PDF se genera en el navegador. El QR del comprobante contiene información y un código de validación, pero no se escanea con la cámara.

## Funcionalidades

### Clientes

- Cartelera con búsqueda y filtro por género; inicio con películas más vendidas y próximos estrenos.
- Detalle de película, funciones, calificaciones y reseñas. La reseña requiere una cuenta registrada y una entrada utilizada para esa película.
- Selección de butacas con categorías accesibles y VIP, consulta de ocupación y actualización en tiempo real con una consulta periódica de respaldo.
- Validación de edad para películas restringidas y captura de fecha de nacimiento para compras invitadas.
- Compra de entradas y Candy Bar como cliente registrado o invitado, con métodos de pago de prueba.
- Preventa con precio reducido, descuento de primera compra, descuento para mayores de 50, cupones y recompensas por puntos.
- Combos de Candy Bar compuestos por productos individuales.
- Historial «Mis compras» para cuentas registradas, con códigos de entrada y retiro, importes, productos, puntos y opción de cancelación cuando está dentro del plazo.
- Cancelación de compra con acreditación como crédito. Las compras invitadas reciben un código de canje; la notificación se conserva como correo simulado.
- Propuestas de películas enviadas por clientes registrados.

### Empleados y administración

- Validación manual de entradas mediante código, disponible para empleados y administradores. La validación es atómica y solo se admite desde 30 minutos antes del inicio hasta el final de la película.
- Validación manual del retiro del Candy Bar con código de retiro.
- Gestión administrativa de películas, funciones, productos y combos.
- Revisión de propuestas de películas y cambio de estado.
- Cancelación administrativa de una función completa, con cancelación de entradas y acreditación correspondiente según la cuenta de cada comprador.
- Gestión de roles existentes (usuario, empleado y administrador); no hay un editor de roles con permisos configurables por sección.
- Reporte diario sencillo de facturación y entradas vendidas.

## Límites conocidos y trabajo pendiente

- No hay escaneo de QR con cámara ni notificaciones push.
- No hay lista de espera para funciones agotadas.
- Los roles son fijos; no se configuran permisos por pantalla.
- Al aceptar una propuesta, la administración cambia su estado, pero no abre una creación de película precargada con los datos de la propuesta.
- No hay una pantalla completa de «Mis películas».
- El reporte es diario y básico; permite descargar PDF y CSV compatible con Excel, pero no incluye gráficos semanales/mensuales ni un archivo XLSX nativo.
- La cancelación de una función acredita el importe; la reubicación se realiza comprando otra función con el crédito disponible, no como un flujo automático.
- Los pagos y correos son simulados.

## Tecnologías y decisiones

- **Angular 22 y TypeScript:** componentes standalone, signals para estado reactivo, formularios reactivos y rutas lazy-loaded.
- **Supabase:** Auth, PostgreSQL, consultas, RPC y Realtime. Las operaciones que requieren consistencia —como confirmar compras, cancelar y validar entradas— dependen de funciones y restricciones en la base de datos.
- **Firebase Hosting:** publicación de la aplicación web.
- **PWA:** manifiesto, iconos y Angular Service Worker habilitado en producción.
- **PDF y QR:** `jspdf` genera el comprobante y `qrcode` crea los códigos en el navegador.
- **Sesiones:** el cliente de Supabase está configurado con `persistSession: false`; recargar la aplicación no conserva la sesión.
- **Standalone:** no se usan módulos `NgModule`. Se eligió la arquitectura standalone de Angular.
- **Promesas:** el acceso a Supabase se hace con su SDK y `async`/`await`. No se usa `HttpClient` directamente ni RxJS Observables para las consultas.

## Estructura

```text
src/app/
├── components/   # pantallas y componentes visuales
├── guards/       # protección de rutas según sesión o rol
├── models/       # interfaces y tipos del dominio
└── services/     # acceso a Supabase y lógica compartida

supabase/
├── functions/    # Edge Functions de Supabase
└── sql/          # scripts SQL, fragmentos, históricos y pruebas
```

La organización de los scripts SQL y sus advertencias están documentadas en [`supabase/sql/README.md`](supabase/sql/README.md). El repositorio no contiene un volcado completo del esquema remoto; varios scripts requieren que ya existan tablas, columnas, funciones y políticas.

## Requisitos

- Node.js y npm compatibles con Angular CLI 22.
- Proyecto de Supabase configurado con las tablas, relaciones, roles, políticas RLS, grants y RPC que usa la aplicación.
- Firebase CLI para publicar en Firebase Hosting.

La clave publicable de Supabase se configura en `src/environments/environment.ts`. No coloques claves `service_role` ni otros secretos en el frontend.

## Ejecutar localmente

```bash
npm install
npm start
```

Abrí `http://localhost:4200/`.

## Compilar y desplegar

```bash
npm run build
firebase deploy
```

La salida de producción se genera en `dist/TP1-CineApp/browser`, que es el directorio publicado por Firebase Hosting.

## Comandos

| Comando | Uso |
| --- | --- |
| `npm start` | Inicia el servidor de desarrollo. |
| `npm run build` | Genera la compilación de producción. |
| `npm run watch` | Compila en modo desarrollo y observa cambios. |
| `npm test` | Ejecuta las pruebas configuradas. |

## Rutas principales

| Ruta | Función |
| --- | --- |
| `/inicio` | Películas destacadas y próximos estrenos. |
| `/cartelera` | Catálogo, búsqueda y propuestas de películas. |
| `/detalle/:id` | Detalle, reseñas y funciones. |
| `/seleccionar-butacas/:id` | Mapa y selección de butacas. |
| `/compra` | Entradas, Candy Bar, descuentos y confirmación. |
| `/candy-bar` | Catálogo de productos y carrito. |
| `/mis-compras` | Compras de clientes registrados. |
| `/admin/peliculas` | Gestión de películas. |
| `/admin/funciones` | Gestión y cancelación de funciones. |
| `/admin/productos` | Gestión de productos y combos. |
| `/admin/propuestas` | Revisión de propuestas de películas. |
| `/admin/usuarios` | Consulta y asignación de roles existentes. |
| `/admin/reportes` | Reporte diario de facturación y entradas. |
| `/validar-entradas` | Validación manual de entradas y retiros de Candy Bar. |
| `/login` y `/registro` | Acceso y registro de clientes. |

## Temas de la cursada

- **Rutas:** conectan URLs con pantallas y parámetros, por ejemplo `/detalle/:id`; se configuran en `src/app/app.routes.ts`.
- **Lazy loading:** importa una pantalla cuando se navega a ella (`loadComponent` / `loadChildren`), reduciendo la carga inicial.
- **Servicios:** separan acceso a Supabase y lógica compartida de las pantallas, por ejemplo `VentaService` y `PeliculaService`.
- **Input/Output:** `PeliculaComponent` recibe una película con `@Input` y comunica la selección al padre mediante `@Output`.
- **HTTP:** las solicitudes de datos las realiza el SDK de Supabase. No se usa Angular `HttpClient` directamente.
- **Observables:** la aplicación prefiere `Promise` y `async`/`await`; el canal `.subscribe()` de Supabase Realtime no es un Observable RxJS.
- **Módulos:** no se usa `NgModule`; la aplicación está organizada con componentes standalone de Angular.
- **Supabase:** aporta autenticación, PostgreSQL, RPC, RLS y Realtime.
- **Firebase:** Firebase Hosting publica la aplicación web.
- **Guards:** controlan el acceso a rutas de cuenta, administración y validación de entradas según sesión o rol.
- **Pipes:** formatean valores de vista, como importes con `CurrencyPipe` y puntuaciones con `DecimalPipe`.
- **Formularios reactivos:** gestionan formularios de registro, películas, funciones, reseñas y fecha de nacimiento.
- **Validators:** comprueban datos del formulario, como campos obligatorios, rangos y formatos; las reglas críticas también se validan en Supabase.
- **Directivas:** las plantillas usan control de flujo `@if`/`@for`, bindings y `ngModel`.
- **PWA:** `manifest.webmanifest`, iconos y Angular Service Worker permiten instalar y cachear la aplicación en producción.
