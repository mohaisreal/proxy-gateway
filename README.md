# Proxy Gateway

Prototipo para un VPS: un navegador Chromium compartido obtiene las respuestas y conserva las cookies en memoria. Los perfiles de `profiles.mjs` fijan dominios, rutas y parámetros permitidos; no se aceptan URLs arbitrarias. `mangadex` ofrece rutas de su API; `webtoon` facilita búsqueda, listas y episodios públicos en español e inglés; `animejara` expone un ejemplo de transporte HTML para un proveedor de streaming. Esta versión no modifica el proveedor AnimeJara ni resuelve reproductores o retransmite vídeo. Los perfiles usan la misma cola y transporte.

MangaDex usa POWBlock, que puede necesitar JavaScript y WebAssembly. Se usa Playwright directamente para esperar la navegación posterior al desafío; **no se usa FlareSolverr**: no hay garantía de que FlareSolverr espere o resuelva POWBlock. WEBTOON intenta primero una petición HTTP pública más ligera y recurre a Chromium si la página devuelve un desafío o falla. Las redirecciones HTTP se limitan al mismo origen y las respuestas a 2 MB; se respeta el estado 429 del sitio. El navegador usa un `User-Agent` de Chrome y oculta el indicador `navigator.webdriver`, ya que el desafío observado en MangaDex entra en un bucle cuando identifica Chromium automatizado. Cloudflare, captchas interactivos o cambios del sitio pueden impedir el acceso. El navegador bloquea las peticiones fuera del origen configurado, salvo las rutas concretas del desafío de MangaDex; esto limita algunos desafíos, pero evita abrir el navegador hacia destinos arbitrarios. El navegador no se expone a los clientes. No se devuelven cookies ni credenciales.

## Despliegue en Dokploy como Application

El repositorio debe estar accesible desde Dokploy y contener estos archivos en la rama seleccionada. Los archivos que solo estén en tu equipo no se despliegan desde Git. La aplicación necesita un único contenedor; no requiere servicio FlareSolverr ni Docker Compose.

1. Crea un proyecto y una **Application** en Dokploy. Configura el proveedor Git, el repositorio `mohaisreal/proxy-gateway` y la rama `main`.
2. En la configuración del repositorio, establece **Build Path** en `/`. En **Build Type**, selecciona `Dockerfile`, con **Dockerfile Path** `Dockerfile` y **Docker Context Path** `.`. Guarda los cambios.
3. En **Advanced → Mounts**, crea un **Volume Mount** con nombre `proxy-gateway-quota` y ruta de montaje `/data`. Sin un volumen persistente montado ahí, el gateway no arranca. En **Environment**, configura `PORT=8091` y, opcionalmente, `MAX_PENDING=20`. Usa una sola réplica: el contador no admite escrituras simultáneas desde varias instancias y la cola y la caché tampoco se comparten.
4. En **Domains**, añade un dominio o genera uno, con ruta `/` y **Container Port** `8091`. Para un dominio propio, apunta el DNS al VPS y activa HTTPS con un certificado válido. No publiques el puerto 8091 en **Advanced → Ports**: Traefik se conecta al puerto interno.
5. Despliega la aplicación. La imagen incluye un healthcheck contra `/health`. Comprueba después `https://TU-DOMINIO/health` y la búsqueda de prueba de abajo. La salud confirma que responde el servidor HTTP; no comprueba que MangaDex o Chromium funcionen.

La primera petición puede tardar hasta aproximadamente un minuto si aparece un desafío. `/dev/shm` debe tener espacio suficiente para Chromium; si hay cierres del navegador o errores de memoria, aumenta la memoria compartida del contenedor si tu versión de Dokploy permite configurarla. La imagen es grande porque incluye Chromium y sus dependencias. Los reinicios descartan las sesiones.

Al actualizar una instalación que usaba 8080, cambia también la variable `PORT` y el **Container Port** del dominio a `8091`; estos dos valores deben coincidir. Mantén el volumen `/data` existente. La URL pública HTTPS no cambia. El puerto del contenedor no identifica ni bloquea visitantes del dominio: las solicitudes a HTTPS siguen llegando a Traefik. Si habías publicado el puerto anterior mediante **Advanced → Ports**, retira únicamente esa publicación de esta aplicación, sin alterar puertos de otros servicios.

Por defecto, `TRUST_PROXY` está desactivado y el límite de 60 peticiones por minuto se aplica a la dirección de la conexión; detrás de Traefik eso puede agrupar a varios usuarios. Si has verificado que solo el proxy de confianza puede alcanzar el contenedor y que sustituye `X-Real-IP` por la IP correcta, establece `TRUST_PROXY=true` y redespliega. Si hay otro proxy delante de Traefik, configura sus direcciones de confianza en Traefik; no aceptes cabeceras enviadas directamente por el cliente. Comprueba el comportamiento de tu instalación antes de depender de este límite.

## Logs y límites de tráfico

Los logs de ejecución se escriben en stdout/stderr en formato JSON y aparecen en los logs de la Application en Dokploy. Se registra el arranque, la parada y, por cada petición distinta de `GET /health`, el proveedor reconocido, el estado HTTP, el tiempo total, el tamaño de respuesta y si procede de caché, de una petición compartida o del origen. Los errores se registran mediante categorías fijas. No se incluyen IPs, rutas, búsquedas, URLs, cabeceras, cookies, cuerpos ni mensajes de error originales. El tiempo incluye la espera en cola y la respuesta del origen. Los logs de acceso de Traefik son independientes: revisa su configuración de privacidad y retención.

La cuota mensual limita a **4,75 TB decimales** (`4.750.000.000.000` bytes) la suma de los cuerpos JSON enviados por el gateway. Deja 250 GB de margen respecto al presupuesto de 5 TB, pero **no garantiza** que el proveedor mida menos de 5 TB: sus cifras pueden incluir cabeceras, TLS, tráfico entrante, retransmisiones, healthchecks, errores 429/503 y otros servicios. Las imágenes de MangaDex no atraviesan el gateway. Consulta también el contador de red del proveedor y configura allí alertas y cortes si están disponibles.

El contador se guarda en `/data/monthly-quota.json` antes de enviar cada respuesta; tras un fallo puede contar bytes no entregados, pero no los descuenta. Se reinicia el día 1 a las 00:00 UTC, que puede diferir del ciclo de facturación del proveedor. Empieza a contar desde la activación, no recupera el tráfico anterior, y borrar o sustituir el volumen reinicia la cuenta. Si no puede guardar el contador, rechaza peticiones con HTTP 503; al llegar al límite responde HTTP 429 con `Retry-After`. `/health` sigue disponible y las respuestas de rechazo y de salud no cuentan. El servicio exige un volumen montado, pero no puede verificar que ese volumen no se vaya a borrar o sustituir. Guarda copias de seguridad y mantén una sola réplica.

Al cruzar 2,5 TB, 4 TB y 4,5 TB se escribe un evento `quota_threshold` en los logs. **Son eventos de log, no notificaciones automáticas**: para recibir avisos fuera de Dokploy hay que conectar un sistema de monitorización. `MONTHLY_QUOTA_BYTES` permite bajar el límite para pruebas o ser más conservador; no admite valores superiores al límite predeterminado. Una cuota de cuerpos JSON no reemplaza los rate limits ni una cuota de tráfico de red impuesta por el proveedor.

Los límites actuales son básicos: 60 solicitudes por minuto por dirección observada, un máximo configurable de 20 peticiones únicas pendientes, una sola petición al origen activa, separación mínima de 250 ms entre inicios y un máximo de 2 MB para el HTML/JSON del origen. El límite por dirección también cuenta las respuestas en caché, pero se aplica después de validar la ruta; el healthcheck no cuenta. Los contadores son por proceso y se pierden al reiniciar. No son un límite de ancho de banda ni una defensa completa contra tráfico distribuido. La caché ocupa como máximo 32 MB; en WEBTOON las búsquedas duran 2 minutos, los listados 5 minutos y los episodios 30 segundos. Los demás perfiles conservan 30 segundos. Las peticiones idénticas en curso se comparten.

Para un servicio público se propone añadir dos capas: (1) un límite global y otro por cliente, con ráfaga acotada y respuesta `429` con `Retry-After`, antes de encolar; (2) límites de concurrencia, tasa de conexiones y tamaño en Traefik, más monitorización de bytes entrantes y salientes y alertas por consumo en el VPS. El límite por cliente solo es fiable si toda la cadena de proxies identifica la IP correctamente y bloquea cabeceras falsificadas. Si se usan varias réplicas, contadores y cuotas tendrían que compartirse, por ejemplo con Redis. Un límite de peticiones no garantiza un máximo de GB transferidos; para eso hacen falta métricas y límites de ancho de banda o cuota en el proxy, firewall o proveedor del VPS. No se ha habilitado automáticamente una política nueva para evitar cortar a usuarios legítimos.

Referencia: [Build Type de Dokploy](https://docs.dokploy.com/docs/core/applications/build-type) y [configuración de dominios](https://docs.dokploy.com/docs/core/domains/others).

## Despliegue alternativo con Docker Compose

Necesitas Docker Compose, un dominio HTTPS y un proxy inverso. En el VPS:

```sh
docker compose up -d --build
curl http://127.0.0.1:8091/health
```

El puerto se publica solo en loopback. Ejemplo de Caddy en el host, que obtiene TLS y sobrescribe la IP indicada por el cliente:

```caddy
gateway.tudominio.example {
    reverse_proxy 127.0.0.1:8091 {
        header_up X-Real-IP {remote_host}
    }
}
```

En este ejemplo Compose activa `TRUST_PROXY=true`: no abras directamente el puerto 8091 a Internet y asegúrate de que Caddy sobrescribe `X-Real-IP`. El volumen `quota-data` conserva el contador entre reinicios. El gateway limita a 60 peticiones por minuto por IP, una cola de 20 peticiones únicas, caché temporal y navegación secuencial. Son límites básicos para una primera prueba, no una garantía contra abuso distribuido; usa también límites en el proxy y monitoriza CPU, memoria y tráfico. Los datos y las cookies son compartidos; no introduzcas credenciales personales.

Comprueba primero:

```sh
curl 'https://gateway.tudominio.example/v1/mangadex/manga?title=one%20piece&limit=1'
curl 'https://gateway.tudominio.example/v1/animejara/catalogo/?q=one'
```

Genera después un manifiesto instalable de Seanime desde la raíz del repositorio separado [seanime-ext](https://github.com/mohaisreal/seanime-ext), donde está la extensión de MangaDex:

```sh
GATEWAY_URL=https://gateway.tudominio.example node src/MangaDex/build.cjs
```

En PowerShell: `$env:GATEWAY_URL='https://gateway.tudominio.example'; node src/MangaDex/build.cjs`. Instala `src/MangaDex/mangadex.json`. La URL no es un secreto y quedará incluida en la extensión. La extensión publicada también permite modificarla en sus ajustes.

## Límites de MangaDex

El proveedor devuelve los nombres de los grupos de traducción y enlaza a MangaDex. Revisa las [condiciones de la API de MangaDex](https://gitlab.com/mangadex-pub/mangadex-api-docs/-/blob/main/index.md), en particular sus requisitos de atribución y de retirada de contenido. Las imágenes se entregan directamente con URLs temporales de MangaDex@Home, sin pasar por el VPS. Esta primera versión no informa a MangaDex@Home del resultado de las descargas, porque Seanime realiza las peticiones de imagen fuera del proveedor; verifica este requisito antes de ponerla en producción. Si el cliente no puede acceder a las imágenes, haría falta una solución específica que implemente también los informes. No hay proxy de imágenes ni vídeo, soporte de cuentas, POST genérico ni despliegue automático al VPS.

Para agregar otro origen, crea una regla estricta en `profiles.mjs`, decide el formato de respuesta y adapta la extensión. No habilites destinos ni redirects arbitrarios. El endpoint de AnimeJara solo devuelve HTML como `{content, upstreamStatus}` y aún no está integrado en una extensión.
