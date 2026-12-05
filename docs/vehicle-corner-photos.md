# Fotos opcionales del estado del vehículo

- La ficha muestra las cuatro esquinas. Los administradores pueden guardarlas desde la ficha y el personal habilitado puede hacerlo en **Editar reserva → Estado del vehículo (Daños)**, junto al croquis de un solo vehículo asignado. En un contrato abierto ya emitido, solo un administrador autorizado puede actualizar la ficha para contratos futuros. No se modifican el croquis ni una copia ya emitida.
- **Elegir foto** conserva exactamente los bytes de un JPG válido de hasta 1 MiB en el almacenamiento privado. No se recomprime ni se aplica marca de agua. **Hacer foto** y otros formatos admitidos usan la conversión existente a JPG de hasta 800 KiB. Al incrustar las imágenes en el PDF se eliminan EXIF/GPS, comentarios y otras etiquetas privadas sin volver a codificar los píxeles; se conserva visualmente la orientación indicada por EXIF mediante la transformación del PDF.
- La primera generación añade las fotos disponibles en una sola página al final. Sin fotos no se añade una página vacía. La carga se adelanta en el editor; una lectura pendiente tiene un máximo de 1,7 s en la generación. No bloquea el contrato por una foto ausente, una subida pendiente o una lectura fallida.
- El PDF ya emitido no cambia al reemplazar una foto de la ficha. Si un administrador solicita la regeneración existente, se copia el anexo marcado de su propio PDF anterior, sin volver a tomar imágenes de la ficha. Si la lectura del PDF anterior falla o supera 1,7 s, se avisa y se conserva el PDF emitido sin cambiar el estado de la reserva. Si se lee correctamente y no tiene anexo marcado, se regenera sin anexo; nunca se presentan fotos actuales como históricas.
- **Imprimir contrato** abre una copia temporal que no incluye la página identificada como anexo fotográfico de ese contrato. No se imprime ninguna copia si la marca presente es incoherente. Un PDF antiguo sin marca no pierde ninguna página. **Descargar PDF** y el correo al cliente siguen usando el archivo completo guardado, con las fotos cuando las haya. La impresión no modifica ni envía documentos.
- El despliegue que admite originales necesita límite de fichero de al menos 1 MiB en el bucket de JPEG privado. La migración inicial crea un bucket privado con permisos por rol de la app (personal y administradores). No se usan enlaces públicos ni se guardan fotos en el navegador de forma persistente. Cada objeto obligatorio de la política debe ser una de cuatro esquinas para un UUID de vehículo real; no hay una tabla nueva.

## Prueba sin servicios ni datos reales

Desde la raíz del repositorio:

```sh
npm ci --prefix app-v84 --ignore-scripts --no-audit --no-fund
npm install --prefix tests --ignore-scripts --no-audit --no-fund --package-lock=false
node tests/vehicle-corner-photos.test.js
```

La prueba recorre los controles de Editar reserva, el botón de generación, y la misma biblioteca que construye el PDF, con imágenes inventadas y todas las lecturas/escrituras simuladas. También se comprueba la conservación exacta del JPG subido, el anexo sin metadatos privados, la orientación, el enrutado de la copia completa al correo simulado y el botón Imprimir con la copia sin fotos. El acceso desde dispositivos físicos y las políticas de Supabase se comprueban fuera de estas pruebas. Aplicar primero la migración en el entorno autorizado y comprobar que la UI puede leer/subir solo con un usuario de personal.
