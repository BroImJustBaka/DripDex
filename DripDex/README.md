# MiClóset

PWA mobile-first para administrar prendas, registrar usos, revisar estadísticas y componer outfits. Código open source y dependencias gratuitas. El modo local guarda prendas en el navegador; para sincronización segura configura Supabase y habilita autenticación.

## Árbol

```text
frontend/  Next.js App Router, TypeScript, Tailwind, PWA
backend/   FastAPI, búsqueda web, visión opcional, estandarización/proxy de imágenes
supabase/  esquema SQL y políticas RLS/Storage
```

## Local

Requisitos: Node.js 20+, Python 3.11+. En una terminal:

```bash
cd frontend
npm install
copy .env.example .env.local
npm run dev
```

Abre `http://localhost:3000`. Si las variables Supabase están vacías, la app trabaja con localStorage (solo en ese navegador/dispositivo). Para búsqueda y visión, en otra terminal ejecuta `cd backend`, crea entorno virtual (`py -m venv .venv`), activa `.venv`, instala `pip install -r requirements.txt`, copia `.env.example` a `.env` y ejecuta `uvicorn app:app --reload --port 8000`. Configura `NEXT_PUBLIC_API_URL=http://localhost:8000` en `frontend/.env.local`.

## Supabase

1. Crea un proyecto gratuito en Supabase y activa Auth (email/password o proveedor elegido).
2. En SQL Editor pega y ejecuta `supabase/schema.sql`.
3. El script crea el bucket privado `prendas-images` con límite de 5 MB y políticas por carpeta de usuario. Guarda objetos como `<uid>/<uuid>.webp`; usa `createSignedUrl` para mostrarlos. En Auth > URL Configuration añade el dominio local y el de producción.
4. Copia Project URL y anon/public key en `frontend/.env.local` como `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

RLS requiere sesión autenticada; todavía no se incluye pantalla de inicio de sesión. No uses service-role en el cliente. El modo local sirve para probar sin proyecto remoto.

## Despliegue gratuito

### Frontend en Vercel

Importa el repositorio desde Vercel, configura Root Directory `frontend`, añade variables de Supabase y `NEXT_PUBLIC_API_URL` con la URL pública del backend. Deploy con preset Next.js.

### Backend en Render o Hugging Face Spaces

En Render crea Web Service desde el repo con Root Directory `backend`, runtime Docker y variables `ALLOWED_ORIGINS=https://tu-app.vercel.app`, `VISION_PROVIDER=none` (o `gemini`) y la clave elegida. Free instances pueden dormir y tardar en despertar. Para Spaces, crea Space tipo Docker, apunta al directorio `backend` y agrega secrets en Settings.

La búsqueda usa DuckDuckGo y puede limitarse/cambiar; no hay garantía de resultados. La ruta de visión Gemini se activa con `VISION_PROVIDER=gemini` y `GEMINI_API_KEY`. Sin clave la respuesta se mantiene vacía para permitir completar etiquetas manualmente. El backend estandariza imágenes a WebP 800×800. Para publicar imágenes remotas del clóset, implementa la subida autenticada a Storage desde cliente con sesión.

## Imágenes y PWA

Al elegir foto se crea un WebP cuadrado optimizado localmente y se intenta quitar fondo con `@imgly/background-removal` (descarga modelos open source al primer uso; si falla, conserva la imagen estandarizada). El service worker precachea la aplicación y usa caché de red; la primera visita requiere conexión. Instala desde el menú del navegador móvil. El input acepta cámara y galería.

## Alcance conocido

La app implementa CRUD y modo local, filtros, comparador de duplicados, reglas de combinación, registro local de uso y editor básico de outfits. La integración autenticada de Storage/Historial, resultados de búsqueda seleccionables, inicio de sesión y manipulación táctil avanzada del lienzo necesitan configuración/desarrollo adicional. La app evita prometer sincronización cuando falta configuración remota.
