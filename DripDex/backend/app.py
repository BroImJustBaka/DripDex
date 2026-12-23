import base64
import io
import json
import os
import time
from collections import defaultdict, deque
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from urllib.parse import urljoin, urlparse

import httpx
import jwt
from ddgs import DDGS
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from PIL import Image, ImageEnhance, ImageOps
from pydantic import BaseModel, Field

app = FastAPI(title='DripDex API', version='1.2.0')

# ALLOWED_ORIGINS=* es intencional mientras se depura con previews de Vercel.
# Para restringir en producción: ALLOWED_ORIGIN_REGEX=https://.*\.vercel\.app
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        o.strip()
        for o in os.getenv('ALLOWED_ORIGINS', 'http://localhost:3000').split(',')
        if o.strip()
    ],
    allow_origin_regex=os.getenv('ALLOWED_ORIGIN_REGEX') or None,
    allow_methods=['*'],
    allow_headers=['*'],
)

STORES = {
    'Zara': 'zara.com',
    'H&M': 'hm.com',
    'Pull&Bear': 'pullandbear.com',
    'Bershka': 'bershka.com',
    'Nike': 'nike.com',
}
# Dominios desde los que /image-proxy acepta descargar. Sin esta lista el
# servicio sería un proxy abierto a cualquier URL, incluida la red interna.
IMAGE_HOSTS = (*STORES.values(), 'zara.net', 'pullandbear.net', 'bershka.net')

CATEGORIES = [
    'playera', 'camisa', 'sudadera', 'chamarra', 'pantalon',
    'short', 'tenis', 'zapato', 'accesorio', 'otro',
]
MAX_IMAGE_BYTES = 10 * 1024 * 1024
RESULTS_PER_STORE = 4
BROWSER_UA = (
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
    '(KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
)


def log_error(route: str, e: Exception) -> str:
    """Imprime siempre la excepción real en los logs de Render."""
    detail = f'{type(e).__name__}: {e}'
    print(f'ERROR EN {route}: {detail}', flush=True)
    return detail


def host_in(url: str, domains) -> bool:
    host = (urlparse(url).hostname or '').lower()
    return any(host == d or host.endswith('.' + d) for d in domains)


def read_upload(image: UploadFile) -> bytes:
    raw = image.file.read(MAX_IMAGE_BYTES + 1)
    if len(raw) > MAX_IMAGE_BYTES:
        raise HTTPException(413, 'La imagen supera 10 MB')
    return raw


# Con SUPABASE_URL, los endpoints que gastan cuota exigen el JWT de una cuenta.
SUPABASE_URL = os.getenv('SUPABASE_URL', '').rstrip('/')
JWKS = (
    jwt.PyJWKClient(f'{SUPABASE_URL}/auth/v1/.well-known/jwks.json', timeout=10)
    if SUPABASE_URL else None
)
CALLS_PER_HOUR = 120
calls: dict[str, deque] = defaultdict(deque)


def require_user(authorization: str = Header('')) -> str | None:
    if not JWKS:
        return None
    token = authorization.removeprefix('Bearer ').strip()
    if not token:
        raise HTTPException(401, 'Inicia sesión para usar esta función.')
    try:
        claims = jwt.decode(
            token,
            JWKS.get_signing_key_from_jwt(token).key,
            algorithms=['ES256', 'RS256'],
            audience='authenticated',
            issuer=f'{SUPABASE_URL}/auth/v1',
            options={'require': ['exp', 'sub']},
        )
    except jwt.PyJWKClientConnectionError as e:
        log_error('la verificación de sesión', e)
        raise HTTPException(503, 'No se pudo verificar tu sesión. Intenta de nuevo.') from e
    except jwt.PyJWTError as e:
        log_error('la verificación de sesión', e)
        raise HTTPException(401, 'Inicia sesión de nuevo para usar esta función.') from e
    recent, now = calls[claims['sub']], time.monotonic()
    while recent and now - recent[0] > 3600:
        recent.popleft()
    if len(recent) >= CALLS_PER_HOUR:
        raise HTTPException(429, 'Llegaste al límite por hora. Intenta más tarde.')
    recent.append(now)
    return claims['sub']


class SearchRequest(BaseModel):
    description: str = Field(min_length=1, max_length=200)


@app.get('/health')
def health():
    return {'status': 'ok'}


def pick_store_rows(rows: list[dict], store: str, domain: str) -> list[dict]:
    found, seen = [], set()
    for x in rows:
        url = x.get('url') or ''
        if url in seen or not host_in(url, [domain]):
            continue
        seen.add(url)
        found.append({
            'title': x.get('title') or store,
            'url': url,
            'image': x.get('image') or '',
            'store': store,
        })
    # Primero las páginas de la tienda en México.
    found.sort(key=lambda r: '/mx/' not in r['url'] and '/es_mx/' not in r['url'])
    return found[:RESULTS_PER_STORE]


def search_store(description: str, store: str, domain: str) -> list[dict]:
    """Busca imágenes, que traen título, enlace y foto; la búsqueda de texto no trae foto."""
    # Bing primero: DuckDuckGo rechaza seguido la IP de Render. Ambos a veces
    # responden vacío sin motivo, por eso se intentan varias formas de preguntar.
    attempts = [
        ('bing', f'{description} {store}'),
        ('bing', f'{description} {store} México'),
        ('bing', f'{description} site:{domain}'),
        ('duckduckgo', f'{description} {store}'),
    ]
    for engine, query in attempts:
        try:
            rows = DDGS(timeout=6).images(
                query, region='mx-es', max_results=60, backend=engine
            )
        except Exception as e:
            log_error(f'/search ({engine}, {store})', e)
            continue
        if found := pick_store_rows(rows, store, domain):
            return found
        print(f'/search ({engine}, {store}): {len(rows)} filas, ninguna de {domain}', flush=True)
    return []


def interleave(groups: list[list[dict]]) -> list[dict]:
    """Alterna tiendas para que ninguna acapare los primeros lugares."""
    return [g[i] for i in range(RESULTS_PER_STORE) for g in groups if i < len(g)]


# La caché evita gastar cuota al repetir una búsqueda. Los errores no se guardan.
@lru_cache(maxsize=1024)
def search_serper_store(description: str, store: str, domain: str) -> list[dict]:
    # El plan gratuito de Serper rechaza el operador site:, por eso va el nombre
    # de la tienda en la consulta y el dominio se filtra después.
    r = httpx.post(
        'https://google.serper.dev/images',
        headers={'X-API-KEY': os.environ['SERPER_API_KEY']},
        json={'q': f'{description} {store}', 'gl': 'mx', 'hl': 'es'},
        timeout=12,
    )
    if r.is_error:
        raise RuntimeError(f'Serper respondió {r.status_code}: {r.text[:300]}')
    data = r.json()
    rows = [
        {'title': x.get('title'), 'url': x.get('link'), 'image': x.get('imageUrl')}
        for x in data.get('images', [])
    ]
    found = pick_store_rows(rows, store, domain)
    print(
        f'/search (serper, {store}): {len(found)} de {len(rows)}, '
        f'créditos {data.get("credits")}',
        flush=True,
    )
    return found


def search_serper(description: str) -> list[dict]:
    """Google Imágenes vía serper.dev, una consulta por tienda."""
    errors = []

    def one(item):
        try:
            return search_serper_store(description, *item)
        except Exception as e:
            log_error(f'/search (serper, {item[0]})', e)
            errors.append(e)
            return []

    with ThreadPoolExecutor(len(STORES)) as pool:
        results = interleave(list(pool.map(one, STORES.items())))
    if not results and errors:
        raise errors[0]
    return results


def search_text(description: str) -> list[dict]:
    sites = ' OR '.join(f'site:{d}' for d in STORES.values())
    rows = DDGS(timeout=10).text(
        f'{description} ({sites})', region='mx-es', max_results=12
    )
    return [
        {'title': x.get('title') or name, 'url': x['href'], 'image': '', 'store': name}
        for x in rows
        for name, domain in STORES.items()
        if host_in(x.get('href') or '', [domain])
    ]


@app.post('/search', dependencies=[Depends(require_user)])
def search(body: SearchRequest, response: Response):
    description = body.description.strip()
    if not description:
        raise HTTPException(422, 'Describe la prenda que buscas')

    # X-Search-Source dice qué buscador respondió y por qué no fue Serper.
    reason = 'falta SERPER_API_KEY'
    if os.getenv('SERPER_API_KEY'):
        try:
            if results := search_serper(description):
                response.headers['X-Search-Source'] = 'serper'
                return results
            reason = 'serper sin resultados de las tiendas'
            print(f'/search: {reason}', flush=True)
        except Exception as e:
            reason = log_error('/search (serper)', e)
    reason = ' '.join(reason.split()).encode('ascii', 'replace').decode()
    response.headers['X-Search-Source'] = f'gratuito ({reason[:300]})'

    # Sin clave, o si Serper falla: buscadores gratuitos, inestables desde Render.
    with ThreadPoolExecutor(len(STORES)) as pool:
        groups = list(pool.map(lambda s: search_store(description, *s), STORES.items()))
    if results := interleave(groups):
        return results
    try:
        return search_text(description)
    except Exception as e:
        detail = log_error('/search', e)
        # ddgs lanza excepción cuando simplemente no hay resultados.
        if 'No results found' in detail:
            return []
        raise HTTPException(502, f'Error en búsqueda: {detail}') from e


@app.post('/standardize', dependencies=[Depends(require_user)])
def standardize(image: UploadFile = File(...), transparent: bool = Form(False)):
    """800x800 WEBP sobre #F5F5F5, o con fondo transparente si ya viene recortada."""
    raw = read_upload(image)
    try:
        im = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert('RGBA')
        alpha = im.getchannel('A')
        # Ignora el halo casi invisible que deja el recorte al calcular el encuadre.
        box = alpha.point(lambda a: 255 if a > 16 else 0).getbbox()
        if not box:
            raise ValueError('la imagen está vacía')
        im, alpha = im.crop(box), alpha.crop(box)
        rgb = ImageEnhance.Brightness(im.convert('RGB')).enhance(1.03)
        rgb = ImageEnhance.Contrast(rgb).enhance(1.03)
        rgb.putalpha(alpha)
        im = ImageOps.contain(rgb, (680, 680))
        canvas = Image.new('RGBA', (800, 800), (245, 245, 245, 0 if transparent else 255))
        canvas.alpha_composite(im, ((800 - im.width) // 2, (800 - im.height) // 2))
        out = io.BytesIO()
        (canvas if transparent else canvas.convert('RGB')).save(
            out, 'WEBP', quality=80, method=4
        )
    except Exception as e:
        raise HTTPException(400, f'Imagen no válida: {log_error("/standardize", e)}') from e
    return {
        'image_base64': base64.b64encode(out.getvalue()).decode(),
        'mime_type': 'image/webp',
    }


GARMENT_FIELDS = (
    'tipo', 'color_principal', 'color_hex', 'estampado_o_detalle',
    'estilo', 'temporada', 'query_busqueda',
)
PROMPT = (
    'Describe la prenda principal de la foto en español de México. '
    'tipo: la categoría que mejor corresponda. '
    'color_principal: nombre corto del color. color_hex: ese color como #RRGGBB. '
    'estampado_o_detalle: máximo 4 palabras, por ejemplo "liso" o "rayas finas". '
    'estilo: una palabra. temporada: primavera, verano, otono, invierno o todo_el_ano. '
    'query_busqueda: 3 a 6 palabras para encontrar una prenda igual en una tienda, sin marca.'
)


# gemini-2.0-flash fue retirado por Google; el alias sigue al Flash vigente.
# Flash-Lite entra cuando el primero está saturado (503) o tarda demasiado.
GEMINI_MODELS = list(dict.fromkeys([
    os.getenv('GEMINI_MODEL') or 'gemini-flash-latest',
    'gemini-3.1-flash-lite',
]))


def ask_gemini(model: str, key: str, payload: dict) -> dict:
    r = httpx.post(
        f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
        # La clave va en el header: en la URL acabaría impresa en logs y errores.
        headers={'x-goog-api-key': key},
        json=payload,
        timeout=20,
    )
    if r.is_error:
        raise RuntimeError(f'Gemini {model} respondió {r.status_code}: {r.text[:400]}')
    parts = r.json()['candidates'][0]['content']['parts']
    return json.loads(''.join(p.get('text', '') for p in parts if not p.get('thought')))


@app.post('/describe', dependencies=[Depends(require_user)])
def describe(image: UploadFile = File(...)):
    raw = read_upload(image)
    key = os.getenv('GEMINI_API_KEY')
    if os.getenv('VISION_PROVIDER', 'none') != 'gemini' or not key:
        return {
            **dict.fromkeys(GARMENT_FIELDS, ''),
            'color_hex': '#888888',
            'temporada': 'todo_el_ano',
        }

    properties = {f: {'type': 'STRING'} for f in GARMENT_FIELDS}
    properties['tipo']['enum'] = CATEGORIES
    payload = {
        'contents': [{'parts': [
            {'text': PROMPT},
            {'inline_data': {
                'mime_type': image.content_type or 'image/jpeg',
                'data': base64.b64encode(raw).decode(),
            }},
        ]}],
        'generationConfig': {
            'responseMimeType': 'application/json',
            'responseSchema': {
                'type': 'OBJECT',
                'properties': properties,
                'required': list(GARMENT_FIELDS),
            },
        },
    }
    detail = ''
    for model in GEMINI_MODELS:
        try:
            return ask_gemini(model, key, payload)
        except Exception as e:
            detail = log_error(f'/describe ({model})', e)
    raise HTTPException(502, f'Error al describir: {detail}')


@app.get('/image-proxy')
def image_proxy(url: str):
    try:
        with httpx.Client(timeout=15, headers={
            'User-Agent': BROWSER_UA,
            'Accept': 'image/avif,image/webp,image/*,*/*;q=0.8',
        }) as client:
            # Redirecciones a mano para validar el dominio en cada salto.
            for _ in range(4):
                if urlparse(url).scheme != 'https' or not host_in(url, IMAGE_HOSTS):
                    raise HTTPException(400, 'URL fuera de las tiendas permitidas')
                with client.stream('GET', url) as r:
                    if r.has_redirect_location:
                        url = urljoin(url, r.headers['location'])
                        continue
                    r.raise_for_status()
                    kind = r.headers.get('content-type', '')
                    if not kind.startswith('image/') or 'svg' in kind:
                        raise HTTPException(415, 'El origen no es una imagen')
                    content = bytearray()
                    for chunk in r.iter_bytes():
                        content += chunk
                        if len(content) > MAX_IMAGE_BYTES:
                            raise HTTPException(413, 'La imagen supera 10 MB')
                    return Response(bytes(content), media_type=kind, headers={
                        'Cache-Control': 'public, max-age=86400',
                        'X-Content-Type-Options': 'nosniff',
                    })
        raise HTTPException(502, 'Demasiadas redirecciones')
    except httpx.HTTPError as e:
        raise HTTPException(502, f'No se pudo traer la imagen: {log_error("/image-proxy", e)}') from e
