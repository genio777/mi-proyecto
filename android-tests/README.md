# Pruebas de ejecución Android

`prepare-android.mjs` copia las fuentes Java de esta carpeta al proyecto Capacitor generado. `NativeSmokeTest` arranca `MainActivity` con AndroidJUnitRunner y consulta el DOM del WebView real. No sustituye el servidor local de Capacitor, los recursos ni las respuestas de red.

La comprobación exige arranque de la versión empaquetada, aviso legal antes del mapa, tres destinos, conectores diferenciados y controles de copia con plugins nativos registrados. La exportación pulsa el botón real, lee el JSON escrito por Filesystem en caché privada, confirma que conserva favoritos válidos y excluye caché geográfica y un SOC inválido. Abre y cierra el selector nativo de compartir sin enviar el archivo a nadie. Una ausencia del DOM, del puente o del archivo provoca fallo. El script de resultados también rechaza cero pruebas, pruebas omitidas o resultados parciales.

La suite incluye persistencia real de los catálogos: una inyección exclusiva desde Java guarda dos estaciones sintéticas en `CacheStorage`, cierra la actividad y abre otro WebView. La aplicación debe mostrar esa copia como guardada y conservar sus fechas. La entrada anterior se preserva en una caché auxiliar y se restaura en un bloque `finally`; los fixtures no se incorporan a la aplicación distribuida. Esta prueba no desactiva la radio ni simula estar sin conexión.

Otra prueba pulsa «Actualizar catálogos» y descarga los JSON públicos de GitHub Pages a través del WebView Android real, sin interceptar la red ni usar REVE autenticado. Exige que la fuente nacional sea «Publicado», que se renueve el instante de guardado y que el inventario recibido sea válido. Un fallo de CORS, TLS, red o validación hace fallar la comprobación; no se sustituye por un éxito de la caché.

Desde la versión 0.1.6 se exigen siete casos. `gpsBlocksRouteWithoutLocation` abre el planificador sin pulsar «Comprobar GPS», introduce origen y destino manuales y exige que el cálculo siga bloqueado, que no existan resultados ni un enlace de navegación externa y que el estado pendiente se conserve al consultar el mapa y regresar. Pulsa además el botón público «Navegar» de una estación y exige el aviso GPS, sin abandonar la aplicación. Comprueba que la actividad permanezca reanudada y su ventana enfocada, sin diálogos automáticos de permisos. No inyecta posiciones, no modifica proveedores del emulador y no comprueba recepción GPS física; las transiciones de calidad, pérdida y recuperación se verifican por separado con posiciones sintéticas en navegador.

En un dispositivo de prueba o emulador conectado:

```bash
npm run build
node scripts/prepare-android.mjs
bash android-tests/run-smoke.sh
```

El workflow Android utiliza un emulador API 35 con aceleración KVM y ejecuta explícitamente la clase `es.cargagratis.app.NativeSmokeTest`, sin incluir el ejemplo de plantilla Capacitor que conserva otro identificador de aplicación. Espera el catálogo empaquetado antes de interactuar y admite callbacks JavaScript de hasta 15 segundos durante el arranque en frío, dentro de cada espera acotada de 45 segundos. Conserva XML, informe HTML, captura y logcat. Estas pruebas no verifican el selector de importación del sistema, GPS físico, sensores del vehículo, cobertura real de estaciones ni disponibilidad de proveedores externos.

El flujo descarga además el APK público 0.1.4 y comprueba su SHA-256 antes de la prueba de coexistencia. Solo el paso del emulador recibe `CARGAGRATIS_ANDROID_PREVIOUS_APK`: el script exige `ro.kernel.qemu=1` antes de instalarlo, crea un fichero privado sintético con `run-as` sin modificar preferencias y ejecuta la suite sobre el APK nuevo de identidad independiente. Después exige que la instalación anterior y ese fichero sigan intactos. Conserva `coexistencia-resultado.txt` en el informe; el APK anterior permanece en el directorio temporal del runner y no se adjunta al informe. Sin esa variable, la ejecución local conserva el comportamiento habitual y no instala el APK anterior.

La distribución sigue siendo de depuración. La firma persistente requiere un almacén privado en secretos de Actions; no se genera uno temporal como solución para actualizaciones. La conexión actual no permite gestionar esos secretos (HTTP 403). Una clave nueva no recupera las firmas de APK entregados anteriormente.
