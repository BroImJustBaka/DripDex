# DripDex

El archivo de tu guardarropa: prendas con foto, uso diario, costo por uso, outfits y un comparador antes de comprar. PWA pensada primero para el celular.

| Carpeta | Qué es | Dónde corre |
| --- | --- | --- |
| `frontend/` | Next.js 14 (App Router), TypeScript | Vercel, https://drip-dex-eight.vercel.app |
| `backend/` | FastAPI (`app.py`) | Render, https://dripdex.onrender.com |
| `supabase/` | Esquema SQL y políticas RLS (opcional) | Supabase |

## Correr en local

Requisitos: Node.js 20+ y Python 3.11+.

```bash
cd backend
py -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app:app --reload --port 8000
```

```bash
cd frontend
npm install
copy .env.example .env.local
npm run dev
```

En `.env.local` usa `NEXT_PUBLIC_API_URL=http://localhost:8000` para apuntar al backend local.

## Dónde se guardan los datos

- **Prendas y fotos:** IndexedDB del navegador (base `dripdex`). Lo guardado con el nombre anterior de la app se migra solo.
- **Outfits:** `localStorage`, clave `dripdex-outfits`.
- **Supabase:** solo se usa si hay una sesión iniciada. La app todavía no tiene pantalla de inicio de sesión, así que hoy todo es local a cada navegador, aunque las variables estén configuradas.

## API

| Ruta | Entrada | Salida |
| --- | --- | --- |
| `GET /health` | | `{ "status": "ok" }` |
| `POST /search` | `{ "description": "playera negra" }` | `[{ title, url, image, store }]` |
| `POST /standardize` | `image`, `transparent` opcional | WEBP 800x800 en base64, sobre `#F5F5F5` o transparente |
| `POST /describe` | `image` | tipo, color, estilo, temporada y `query_busqueda` |
| `GET /image-proxy?url=` | Imagen de las tiendas soportadas | La imagen |

### Variables en Render

| Variable | Valor | Nota |
| --- | --- | --- |
| `ALLOWED_ORIGINS` | `*` | Intencional mientras se depura: cada preview de Vercel tiene una URL distinta |
| `ALLOWED_ORIGIN_REGEX` | `https://.*\.vercel\.app` | Opcional. Para restringir en producción, junto con `ALLOWED_ORIGINS=https://drip-dex-eight.vercel.app` |
| `VISION_PROVIDER` | `gemini` | Con `none`, `/describe` responde campos vacíos |
| `GEMINI_API_KEY` | tu clave | |
| `SERPER_API_KEY` | tu clave de serper.dev | Búsqueda en tiendas. Sin ella se usan buscadores gratuitos |
| `GEMINI_MODEL` | `gemini-flash-latest` | Opcional. `gemini-2.0-flash` fue retirado por Google el 1 de junio de 2026. Si el modelo está saturado se intenta `gemini-3.1-flash-lite` |

### Errores

Los endpoints imprimen siempre la excepción real en los logs de Render (`ERROR EN /search: Tipo: mensaje`) y la devuelven en `detail`. No la cambies por un mensaje genérico mientras se depura.

## Notas

- `/search` usa Google Imágenes vía Serper si existe `SERPER_API_KEY`, con una consulta por tienda (cinco por búsqueda nueva) porque su plan gratuito no permite `site:`. La cabecera `X-Search-Source` de la respuesta dice qué buscador contestó y por qué. Sin clave, o si Serper falla, recurre a `ddgs` (Bing y DuckDuckGo), que desde la IP de Render suele devolver pocos resultados y sin foto.
- `next.config.mjs` marca los archivos de `onnxruntime` como ya minificados. Sin eso, SWC falla con `import.meta cannot be used outside of module code`. No hace falta `swcMinify: false`, opción que Next.js elimina en la versión 15.
- El recorte de fondo corre en el navegador y descarga el modelo la primera vez.
- Render gratis duerme el servicio; la primera petición puede tardar cerca de un minuto.
