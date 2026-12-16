# QuickBooks Online OAuth

La rama prepara el flujo para probarlo primero en Intuit Sandbox. Las páginas usan la sesión de Larios Rental Pro en el mismo origen. El servidor comprueba el rol de administrador y la lista específica de usuarios financieros. El callback valida una sesión de diez minutos que se consume de forma atómica y exige la cookie del navegador que inició el flujo.

## Configuración de sandbox

- Alojar las dos páginas y su JavaScript bajo el mismo origen que la aplicación publicada. El script debe apuntar a la función del entorno elegido. Usar cuentas de pruebas cuando el entorno sea aislado.
- Desplegar `quickbooks-oauth` con verificación de JWT de pasarela desactivada para permitir el callback y el formulario de Intuit. Las acciones de administración comprueban el token en Supabase Auth. Registrar en Intuit la URL HTTPS exacta de `/functions/v1/quickbooks-oauth/callback`.
- Si aún solo se dispone del proyecto de producción, solicitar aprobación antes de activar la prueba allí. Aislar el acceso a QuickBooks con credenciales de Intuit Sandbox. Un proyecto Supabase de pruebas separado requiere el esquema equivalente y un frontend configurado para dicho proyecto.
- Configurar como secretos de Edge Function `QB_ENVIRONMENT=sandbox`, `QB_CLIENT_ID`, `QB_CLIENT_SECRET`, `QB_REDIRECT_URI`, `QB_APP_URL` (URL completa de la página de conexión), `QB_ADMIN_USER_IDS` (UUID separados por comas), `QB_TOKEN_KEY` (32 bytes aleatorios codificados en base64url) y `QB_DATABASE_URL`. Opcionalmente fijar `QB_EXPECTED_REALM` al identificador de la empresa sandbox.
- El usuario Postgres de `QB_DATABASE_URL` debe ser exclusivo para esta función, con TLS y credenciales generadas fuera del repositorio. Conceder `USAGE` en `finance_internal`, `SELECT, INSERT, UPDATE` en sesiones OAuth y conexiones, `INSERT` en la tabla de auditoría y `USAGE` en su secuencia. Crear políticas RLS para ese rol en las tres tablas según esos permisos. No añadir el esquema a la API de datos. Probar los permisos efectivos del rol antes del despliegue. Mantener la clave de cifrado en custodia, con rotación planificada.
- Comprobar el origen, el retorno de Intuit y sus cookies en un navegador real. Probar consentimiento válido, cancelación, callback manipulado, reutilización de estado, consulta de empresa, caducidad y renovación, reconexión y revocación. Verificar los eventos de la tabla de auditoría sin leer el contenido de los tokens. La comprobación de empresa solo hace un GET a QuickBooks.
- Si se despliega una edición de producción, usar configuración y secretos de producción y fijar `QB_EXPECTED_REALM`. Separar el sandbox y producción. Verificar las URLs de conexión y desconexión publicadas y los requisitos de Intuit antes de habilitar el acceso en producción.

El permiso de contabilidad de Intuit no es granular para lectura. Este código permite intercambiar, renovar y revocar tokens, y únicamente consulta `CompanyInfo` mediante GET en la API contable. Las tareas de extracción y de Supabase Cron se activarán tras validar la conexión y sus permisos.

## Estado del Sandbox de Larios Rental

El frontend de pruebas se publica en `/pruebas/contabilidad-conexion.html`. El Sandbox usa la conexión administrada por Supabase para abrir cada transacción y aplica inmediatamente `SET LOCAL ROLE larios_quickbooks_sandbox` antes de ejecutar SQL de la integración. Si el cambio de rol falla, la operación se cancela. Las políticas del rol limitan sesiones y conexiones al entorno de pruebas. El acceso a auditoría es solo de inserción. La clave AES se generó dentro de Vault y se obtiene por una función privada de acceso restringido a una clave concreta. La configuración de producción conserva el mecanismo de credenciales independiente indicado antes.

## Importación de facturas de sandbox

La función consulta hasta diez facturas por identificador con la API de contabilidad de QuickBooks. Guarda identificador, número de documento, fecha, moneda, importe total y saldo pendiente. La clave primaria combina el identificador de empresa y el de factura. Cada ejecución compara moneda, importe y saldo por factura antes de guardar. Una repetición guarda solo altas o cambios.

Para iniciar una ejecución desde Supabase, el operador de base de datos puede usar esta consulta. El permiso de un solo uso caduca en dos minutos y la consulta devuelve únicamente los identificadores de ejecución y de solicitud.

```sql
with ticket as materialized (
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') as value
), run as (
  insert into finance_internal.quickbooks_sandbox_invoice_runs(ticket_hash)
  select rtrim(translate(encode(sha256(convert_to('sandbox-invoices:' || value, 'UTF8')), 'base64'), '+/', '-_'), '=') from ticket
  returning id
)
select run.id as run_id, net.http_post(
  url := 'https://yowwxoeubqduwiyubyru.supabase.co/functions/v1/quickbooks-oauth/import-sandbox-invoices',
  headers := jsonb_build_object('Content-Type','application/json','X-QB-Import-Ticket',ticket.value),
  body := '{}'::jsonb, timeout_milliseconds := 25000
) as request_id from run cross join ticket;
```

Consulta el resultado después de que termine el trabajo.

```sql
select id, status, result, error_code
from finance_internal.quickbooks_sandbox_invoice_runs
order by requested_at desc
limit 2;
```

El resultado incluye altas, cambios, filas guardadas y totales de origen y destino por moneda. La cuenta de empresa real se habilita mediante otro flujo. La importación aquí se ejecuta bajo demanda.
