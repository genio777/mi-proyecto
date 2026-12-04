# Reparación del arranque móvil 0.1.5

Revisión del 4 de diciembre de 2026, partiendo de `49d92ed09e16583ea8e0c9e10951bcdb7ccf4300` en `main`. La rama de recuperación OPI se mantiene en `87dc5113a816939ef259203235f53de066871359`.

## Fallo reproducido

La web publicada respondió correctamente con HTML, JavaScript, CSS, catálogo y mosaicos. Con un navegador actual se mostró el mapa sin errores. Al retirar `Object.hasOwn`, ausente en motores antiguos, el mismo código y los mismos datos públicos produjeron `TypeError: Object.hasOwn is not a function`, desapareció el mapa y el elemento raíz quedó vacío. No se usaron datos ficticios ni se desactivó TLS en esta comprobación.

La descripción del catálogo se ejecutaba desde un efecto React. El `try/catch` situado alrededor de `createRoot().render()` no capturaba ese error posterior; el diagnóstico HTML solo se mostraba mientras seguía presente el texto inicial de carga. Así, ambos mecanismos dejaban sin respuesta la pantalla vacía.

También se comprobaron dos dependencias incompatibles en la búsqueda de direcciones: `Array.prototype.at` y `AbortSignal.timeout`. La reparación utiliza índices, `hasOwnProperty.call` y un `AbortController` con el mismo límite de cuatro segundos y limpieza del temporizador.

Esta reproducción demuestra el defecto de compatibilidad; no identifica la versión concreta del navegador o WebView del teléfono del titular, que no se ha inspeccionado.

La prueba con el catálogo real también reprodujo una cancelación involuntaria: si el catálogo nacional terminaba de llegar durante una búsqueda internacional, se abortaba la descarga del país. La recepción nacional ya no cancela esa búsqueda independiente; ambas publicaciones se combinan mediante actualizaciones funcionales. El aviso de búsqueda vacía se deriva de los registros actuales y del radio, sin reutilizar un recuento capturado antes de cargar España. Dos pruebas con respuestas retenidas cubren esos órdenes de llegada; la prueba original con datos reales de Moscú conserva sus aserciones.

El titular precisó que veía los menús, pero ningún recuadro. La inspección a 390 × 844 mostró el mapa existente a 1.878 px del inicio y comprobó que la pestaña «Mapa» no acercaba el recuadro. Esa acción ahora abre la pestaña, desplaza la vista al mapa y lo enfoca. El inicio conserva el aviso legal visible, sin desplazamiento automático. Dos pruebas móviles y la prueba de arranque Android comprueban este acceso directo.

## Recuperación y APK

La aplicación cuenta con una pantalla de recuperación para errores de renderizado y efectos. Permite reintentar y exportar una copia JSON de los datos personales sin borrarlos. El diagnóstico previo a React también contempla recursos que no llegan a cargar y una raíz vacía.

La descarga pública anterior, 0.1.4 del 16 de noviembre, no incorporaba las correcciones posteriores del repositorio. La actualización de catálogos solo descarga datos JSON; no sustituye el JavaScript empaquetado. La versión 0.1.5 utiliza código Android 105 para identificar el binario reparado.

El APK de pruebas se instala como una aplicación separada (`es.cargagratis.app.pruebas.v105`). Esto evita exigir la eliminación de la instalación anterior cuando los certificados de depuración son distintos. La instalación paralela conserva la aplicación anterior, pero no copia automáticamente sus ajustes: puede importarse una copia JSON existente. No se ha creado una clave permanente ni se han modificado los secretos de REVE.

## Alcance de las comprobaciones

Las pruebas de compatibilidad retiran las tres API citadas antes del arranque en Chromium; comprueban mapa, actualización del catálogo, búsqueda, favoritos y perfiles. Las pruebas de recuperación provocan un fallo de renderizado y verifican el reintento y la exportación de datos. Estos casos complementan las pruebas generales de navegador y la instrumentación del APK en Android 35; no sustituyen la comprobación en el teléfono del titular.

Se aprobaron 302 pruebas Node, TypeScript, la compilación web y la validación del catálogo. Con datos reales y las tres API retiradas, el mapa y la búsqueda «28013, Madrid, España» funcionaron sin errores. Un itinerario real Madrid → Alcalá de Henares → Guadalajara → Madrid, con tres destinos y sin necesidad de recargar, devolvió 115 km en 2,46 segundos de cálculo y mantuvo la reserva del 15 % en las tres llegadas. Esta medición no se extrapola a viajes largos ni a las condiciones de tráfico.

Las pruebas de navegador del planificador interceptan los dos accesos OSRM configurados; anteriormente solo interceptaban uno y podían contactar accidentalmente el servicio real. Las comprobaciones de 45 segundos totales y de 4/20 segundos para 100/500 km mantienen sus límites, haciendo que cada respuesta simulada respete el plazo individual actual de su servicio.

El workflow Android verifica la firma, el SHA-256, la versión, el identificador real y la autoridad FileProvider con las herramientas del SDK. En el emulador instala primero el APK público 0.1.4 comprobado, ejecuta las seis pruebas sobre el nuevo APK y comprueba que la instalación anterior y un fichero privado sintético permanezcan intactos. Sus resultados y metadatos se conservan en `android-runtime-report`; una ejecución fallida no publica el APK.
