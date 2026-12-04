# Fotos opcionales del estado del vehículo

- La ficha de cada vehículo muestra cuatro esquinas. Los administradores pueden guardar fotos desde la ficha; el personal habilitado puede hacerlo al editar una reserva de un solo vehículo asignado. El croquis y su control de marcas no se sustituyen.
- La cámara trasera y la selección de archivo son opciones independientes. Una foto se considera guardada solo después de la confirmación del almacenamiento. Se corrige la orientación que aplica el navegador, se vuelve a codificar como JPG sin metadatos de cámara/GPS y se limita a 800 KiB.
- La primera generación añade las fotos disponibles en una sola página al final. Sin fotos no se añade una página vacía. La carga se adelanta en el editor; una lectura pendiente tiene un máximo de 1,7 s en la generación. No bloquea el contrato por una foto ausente, una subida pendiente o una lectura fallida.
- El PDF ya emitido no cambia al reemplazar una foto de la ficha. Si un administrador solicita la regeneración existente, se copia el anexo marcado de su propio PDF anterior, sin volver a tomar imágenes de la ficha. Si la lectura del PDF anterior falla o supera 1,7 s, se avisa y se conserva el PDF emitido sin cambiar el estado de la reserva. Si se lee correctamente y no tiene anexo marcado, se regenera sin anexo; nunca se presentan fotos actuales como históricas.
- La migración crea un bucket privado con permisos por rol de la app (personal y administradores). No se usan enlaces públicos ni se guardan fotos en el navegador de forma persistente. Cada objeto obligatorio de la política debe ser una de cuatro esquinas para un UUID de vehículo real; no hay una tabla nueva.

## Prueba sin servicios ni datos reales

Desde la raíz del repositorio:

```sh
npm ci --prefix app-v84 --ignore-scripts --no-audit --no-fund
npm install --prefix tests --ignore-scripts --no-audit --no-fund --package-lock=false
node tests/vehicle-corner-photos.test.js
```

La prueba recorre los controles de Editar reserva, el botón de generación, y la misma biblioteca que construye el PDF, con imágenes inventadas y todas las lecturas/escrituras simuladas. El acceso desde un dispositivo físico y las políticas de Supabase deben revisarse en un entorno de prueba antes del despliegue. Aplicar primero la migración en el entorno autorizado y comprobar que la UI puede leer/subir solo con un usuario de personal.
