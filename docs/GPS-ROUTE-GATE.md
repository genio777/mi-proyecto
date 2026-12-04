# Ubicación necesaria para calcular rutas

Cambio solicitado por el titular después de probar la aplicación dentro y fuera de un hospital: todas las rutas requieren una ubicación válida, incluidos los orígenes introducidos manualmente. El origen manual se conserva; el GPS no lo sustituye.

## Criterio y comportamiento

La posición debe incluir coordenadas finitas dentro de rango, precisión estimada mayor que cero y no superior a 50 m, y una marca de tiempo válida de los últimos 30 segundos. Se rechazan fechas más de cinco segundos futuras. Las coordenadas solas no bastan. El proveedor puede combinar GPS, Wi-Fi y red móvil; estas API no identifican recepción por satélite ni certifican la precisión física.

La aplicación inicia el seguimiento solo tras una acción explícita: **Comprobar GPS**, **Mi ubicación** o captura de un punto personal. La primera espera está limitada a 15 segundos; la interfaz explica estados de permiso, ausencia, precisión insuficiente, caducidad y recuperación. **Detener GPS** revoca inmediatamente la autorización. No hay un cálculo pendiente que se dispare automáticamente al recuperar la ubicación.

El botón de cálculo está deshabilitado sin posición válida. El manejador vuelve a comprobarla inmediatamente antes de iniciar trabajo, al aceptar resultados intermedios y antes de publicar la ruta, incluso si los temporizadores se retrasan en segundo plano. Los errores y la caducidad cancelan el cálculo activo; las respuestas tardías no lo reactivan. Un nuevo dato GPS válido durante el cálculo no cambia el origen que se fijó al pulsar el botón ni cancela por sí solo el itinerario.

La misma comprobación protege los botones **Navegar** y el enlace de indicaciones externas. Consultar el mapa, buscar cargadores, gestionar favoritos o editar perfiles sigue disponible sin GPS. Un itinerario ya completado no se recalcula por cambios de señal.

## Datos y límites de las pruebas

Las coordenadas, marcas de tiempo y seguimiento se conservan solo en memoria de la sesión. No se añaden al esquema de copia JSON ni a `localStorage`. El seguimiento se cancela al desmontar la aplicación o abandonar la página; volver desde la caché del navegador no lo reinicia automáticamente. Los identificadores nativos que llegan tarde se limpian y sus callbacks quedan revocados.

Las pruebas controladas cubren ausencia, errores de permisos y proveedor, precisión, fechas inválidas, caducidad, recuperación, pausa de temporizadores, cancelación y cambios de posición durante una ruta. Las respuestas y ubicaciones sintéticas pertenecen solo a los tests. La instrumentación Android comprueba el bloqueo con origen manual sin solicitar ni falsear una posición. Las condiciones reales de GPS, Wi-Fi y permisos del teléfono requieren la prueba del titular.

Se mantiene la rama estable OPI y la distribución de pruebas en paralelo de la versión anterior; el APK 0.1.6 usa código 106 e identidad independiente `es.cargagratis.app.pruebas.v106`.
