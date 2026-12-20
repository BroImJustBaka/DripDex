import os, io, json, base64
from urllib.parse import urlparse
import httpx
from PIL import Image, ImageEnhance, ImageOps
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel
from duckduckgo_search import DDGS

app = FastAPI(title='MiClóset API')

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv('ALLOWED_ORIGINS', 'http://localhost:3000').split(','),
    allow_methods=['*'],
    allow_headers=['*'],
)

class SearchRequest(BaseModel):
    description: str

@app.get('/health')
def health():
    return {'status': 'ok'}

@app.post('/search')
def search(body: SearchRequest):
    try:
        query = (
            f"{body.description} clothes shop product "
            "site:zara.com OR site:hm.com OR site:pullandbear.com "
            "OR site:bershka.com OR site:nike.com"
        )
        with DDGS() as ddgs:
            rows = list(ddgs.text(query, max_results=12))
        return [
            {
                'title': x.get('title', ''),
                'url': x.get('href', ''),
                'image': x.get('image') or '',
                'store': urlparse(x.get('href', '')).netloc,
            }
            for x in rows
        ]
    except Exception as e:
        print(f"ERROR EN /search: {type(e).__name__}: {e}")
        raise HTTPException(502, f'Error en búsqueda: {type(e).__name__}: {e}') from e

@app.post('/standardize')
async def standardize(image: UploadFile = File(...)):
    try:
        im = Image.open(io.BytesIO(await image.read())).convert('RGB')
        im.thumbnail((680, 680))
        canvas = Image.new('RGB', (800, 800), '#F5F5F5')
        canvas.paste(im, ((800 - im.width) // 2, (800 - im.height) // 2))
        canvas = ImageEnhance.Contrast(
            ImageEnhance.Brightness(canvas).enhance(1.03)
        ).enhance(1.03)
        out = io.BytesIO()
        canvas.save(out, 'WEBP', quality=78, method=6)
        return {
            'image_base64': base64.b64encode(out.getvalue()).decode(),
            'mime_type': 'image/webp',
        }
    except Exception as e:
        raise HTTPException(400, 'Imagen no válida') from e

@app.post('/describe')
async def describe(image: UploadFile = File(...)):
    provider = os.getenv('VISION_PROVIDER', 'none')
    raw = await image.read()
    if provider == 'gemini' and os.getenv('GEMINI_API_KEY'):
        mime = image.content_type or 'image/jpeg'
        data = base64.b64encode(raw).decode()
        prompt = (
            'Describe la prenda. Responde solo JSON con '
            'tipo,color_principal,color_hex,estampado_o_detalle,estilo,temporada,query_busqueda.'
        )
        async with httpx.AsyncClient(timeout=45) as client:
            r = await client.post(
                'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key='
                + os.environ['GEMINI_API_KEY'],
                json={
                    'contents': [
                        {
                            'parts': [
                                {'text': prompt},
                                {'inline_data': {'mime_type': mime, 'data': data}},
                            ]
                        }
                    ]
                },
            )
            r.raise_for_status()
            txt = r.json()['candidates'][0]['content']['parts'][0]['text']
            return json.loads(
                txt.removeprefix('```json').removesuffix('```').strip()
            )
    return {
        'tipo': '',
        'color_principal': '',
        'color_hex': '#888888',
        'estampado_o_detalle': '',
        'estilo': '',
        'temporada': 'todo_el_ano',
        'query_busqueda': '',
    }

@app.get('/image-proxy')
async def image_proxy(url: str):
    if urlparse(url).scheme not in ('http', 'https'):
        raise HTTPException(400, 'URL inválida')
    async with httpx.AsyncClient(follow_redirects=True, timeout=15) as client:
        r = await client.get(url)
        r.raise_for_status()
        ct = r.headers.get('content-type', '')
    if not ct.startswith('image/'):
        raise HTTPException(415, 'El origen no es una imagen')
    return Response(
        r.content,
        media_type=ct,
        headers={'Cache-Control': 'public,max-age=3600'},
    )
