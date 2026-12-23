import { createClient } from '@supabase/supabase-js';

export type Garment = {
  id: string;
  nombre: string;
  categoria: string;
  color_nombre: string;
  color_hex: string;
  temporada: string[];
  ocasion: string[];
  tags: string[];
  estado: string;
  prestada_a?: string | null;
  precio: number;
  veces_usada: number;
  ultimo_uso?: string | null;
  imagen_url: string;
  imagen_origen: string;
  tienda_url?: string | null;
  notas?: string | null;
  created_at: string;
};

/** Posición (centro) y ancho en porcentaje del lienzo, para dibujarlo a cualquier tamaño. */
export type Piece = { key: string; id: string; x: number; y: number; w: number };
export type Outfit = { id: string; nombre: string; piezas: Piece[]; created_at: string };

export const CATEGORIES: Record<string, string> = {
  playera: 'Playera',
  camisa: 'Camisa',
  sudadera: 'Sudadera',
  chamarra: 'Chamarra',
  pantalon: 'Pantalón',
  short: 'Short',
  tenis: 'Tenis',
  zapato: 'Zapato',
  accesorio: 'Accesorio',
  otro: 'Otro',
};

export const STATES: Record<string, string> = {
  en_closet: 'En clóset',
  en_lavadora: 'En lavadora',
  prestada: 'Prestada',
};

/** imagen_origen de una foto con fondo transparente. */
export const CUTOUT = 'camara_procesada';
const DEFAULT_HEX = '#888888';

/* ---------- Guardado ---------- */

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export const supabase = url && key ? createClient(url, key) : null;

/**
 * Supabase solo se usa con sesión iniciada. Sin sesión, RLS responde una lista
 * vacía sin error, y la app creía que el clóset no tenía prendas.
 */
async function remote() {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session ? supabase : null;
}

// IndexedDB y no localStorage: las fotos llenarían sus 5 MB con unas decenas de prendas.
const LEGACY_ITEMS = 'micloset-items';
let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('dripdex', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('prendas', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch((e) => {
    dbPromise = null;
    throw e;
  });
  return dbPromise;
}

async function store<T>(
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T> | void
): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('prendas', mode);
    const req = run(tx.objectStore('prendas'));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

/** Pasa a IndexedDB las prendas guardadas con el nombre anterior de la app. */
async function migrateLegacy() {
  const saved = localStorage.getItem(LEGACY_ITEMS);
  if (!saved) return;
  let rows: Garment[] = [];
  try {
    rows = JSON.parse(saved);
  } catch {
    return;
  }
  await store('readwrite', (s) => {
    rows.forEach((r) =>
      s.put({
        ...r,
        // Las URLs blob: morían al cerrar la pestaña; esa foto ya no existe.
        imagen_url: r.imagen_url?.startsWith('blob:') ? '' : r.imagen_url,
      })
    );
  });
  localStorage.removeItem(LEGACY_ITEMS);
}

export async function listGarments(): Promise<Garment[]> {
  const db = await remote();
  if (db) {
    const { data, error } = await db
      .from('prendas')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data as Garment[];
  }
  await migrateLegacy();
  const rows = (await store<Garment[]>('readonly', (s) => s.getAll())) || [];
  return rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function saveGarment(row: Garment) {
  const db = await remote();
  if (db) {
    const { error } = await db.from('prendas').upsert(row);
    if (error) throw error;
    return;
  }
  await store('readwrite', (s) => s.put(row));
  navigator.storage?.persist?.().catch(() => {});
}

export async function removeGarment(id: string) {
  const db = await remote();
  if (db) {
    const { error } = await db.from('prendas').delete().eq('id', id);
    if (error) throw error;
    return;
  }
  await store('readwrite', (s) => s.delete(id));
}

export function newGarment(partial: Partial<Garment>): Garment {
  return {
    id: crypto.randomUUID(),
    nombre: '',
    categoria: 'otro',
    color_nombre: '',
    color_hex: DEFAULT_HEX,
    temporada: [],
    ocasion: [],
    tags: [],
    estado: 'en_closet',
    precio: 0,
    veces_usada: 0,
    imagen_url: '',
    imagen_origen: 'galeria',
    created_at: new Date().toISOString(),
    ...partial,
  };
}

const OUTFITS = 'dripdex-outfits';
const LEGACY_OUTFIT = 'micloset-outfit';

// Dónde cae cada tipo de prenda: x, y y ancho, en porcentaje.
const SPOTS: Record<string, [number, number, number]> = {
  torso: [36, 28, 48],
  capa: [66, 30, 50],
  piernas: [42, 70, 56],
  pies: [76, 82, 32],
  accesorio: [86, 14, 24],
};

/** Acomoda una prenda como se vería puesta; las repetidas se recorren un poco. */
export function placePiece(id: string, categoria: string, repeated: number): Piece {
  const [x, y, w] = SPOTS[GROUP[categoria]] || [50, 50, 38];
  const shift = (repeated % 4) * 6;
  return { key: crypto.randomUUID(), id, x: x - shift, y: y + shift / 2, w };
}

export function listOutfits(): Outfit[] {
  try {
    const saved = localStorage.getItem(OUTFITS);
    if (saved) return JSON.parse(saved);
    const old = JSON.parse(localStorage.getItem(LEGACY_OUTFIT) || 'null');
    if (!old?.ids) return [];
    return [
      {
        id: 'anterior',
        nombre: old.n,
        piezas: old.ids.map((id: string, i: number) => placePiece(id, 'otro', i)),
        created_at: new Date().toISOString(),
      },
    ];
  } catch {
    return [];
  }
}

export function writeOutfits(rows: Outfit[]) {
  localStorage.setItem(OUTFITS, JSON.stringify(rows));
  localStorage.removeItem(LEGACY_OUTFIT);
}

/* ---------- API ---------- */

export type StoreResult = { title: string; url: string; image: string; store: string };
export type Description = {
  tipo: string;
  color_principal: string;
  color_hex: string;
  estampado_o_detalle: string;
  estilo: string;
  temporada: string;
  query_busqueda: string;
};

const API = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '');
// Render gratis duerme el servicio; despertarlo puede tardar cerca de un minuto.
const API_TIMEOUT = 75_000;

async function api<T>(path: string, init: RequestInit): Promise<T> {
  if (!API) throw new Error('Falta configurar NEXT_PUBLIC_API_URL.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), API_TIMEOUT);
  try {
    const res = await fetch(API + path, { ...init, signal: controller.signal });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(
        typeof body?.detail === 'string' ? body.detail : `El servidor respondió ${res.status}.`
      );
    }
    return await res.json();
  } catch (e) {
    console.warn(`DripDex API ${path}:`, e);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** Despierta el servidor antes de que haga falta. */
export function wakeApi() {
  if (API) fetch(`${API}/health`).catch(() => {});
}

export const searchStores = (description: string) =>
  api<StoreResult[]>('/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ description }),
  });

export const proxied = (image: string) => `${API}/image-proxy?url=${encodeURIComponent(image)}`;

/** Devuelve null si la visión está desactivada en el servidor. */
export async function describeImage(image: Blob): Promise<Description | null> {
  const body = new FormData();
  body.append('image', image, 'prenda.jpg');
  const d = await api<Description>('/describe', { method: 'POST', body });
  return d.tipo || d.color_principal || d.query_busqueda ? d : null;
}

async function standardize(image: Blob, transparent: boolean): Promise<string> {
  const body = new FormData();
  body.append('image', image, 'prenda');
  body.append('transparent', String(transparent));
  const r = await api<{ image_base64: string; mime_type: string }>('/standardize', {
    method: 'POST',
    body,
  });
  return `data:${r.mime_type};base64,${r.image_base64}`;
}

/* ---------- Imágenes ---------- */

/** Achica la foto de la cámara para no subir 10 MB por datos móviles. */
export async function shrink(file: Blob, max = 1280): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#F5F5F5';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('No se pudo leer la imagen'))),
      'image/jpeg',
      0.88
    )
  );
}

/** Versión local de /standardize. Devuelve data URL: las blob: se pierden al recargar. */
export async function optimizeImage(file: Blob, transparent = false): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const size = 800;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  if (!transparent) {
    ctx.fillStyle = '#F5F5F5';
    ctx.fillRect(0, 0, size, size);
  }
  const scale = Math.min(680 / bitmap.width, 680 / bitmap.height);
  const w = bitmap.width * scale;
  const h = bitmap.height * scale;
  ctx.filter = 'brightness(1.03) contrast(1.03)';
  ctx.drawImage(bitmap, (size - w) / 2, (size - h) / 2, w, h);
  return canvas.toDataURL('image/webp', 0.82);
}

/** Quita el fondo en el navegador y normaliza en el servidor, con respaldo local en cada paso. */
export async function processPhoto(
  photo: Blob
): Promise<Pick<Garment, 'imagen_url' | 'imagen_origen'>> {
  let source = photo;
  let transparent = false;
  try {
    const { removeBackground } = await import('@imgly/background-removal');
    source = await removeBackground(photo, { model: 'isnet_quint8' });
    transparent = true;
  } catch (e) {
    console.warn('No se pudo quitar el fondo:', e);
  }
  const imagen_url = await standardize(source, transparent).catch(() =>
    optimizeImage(source, transparent)
  );
  return { imagen_url, imagen_origen: transparent ? CUTOUT : 'galeria' };
}

/* ---------- Texto y color ---------- */

/** Minúsculas y sin acentos, para comparar texto escrito de cualquier forma. */
export const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const words = (s: string) => plain(s).split(/[^a-z0-9]+/).filter((w) => w.length > 3);

const SYNONYMS: Record<string, string[]> = {
  playera: ['playera', 'camiseta', 'polo', 'top', 'blusa', 'tshirt'],
  camisa: ['camisa', 'guayabera'],
  sudadera: ['sudadera', 'hoodie', 'sueter', 'jersey', 'cardigan'],
  chamarra: ['chamarra', 'chaqueta', 'abrigo', 'saco', 'blazer', 'rompevientos', 'chaleco'],
  pantalon: ['pantalon', 'jean', 'jogger', 'pants', 'chino', 'falda', 'legging'],
  short: ['short', 'bermuda'],
  tenis: ['tenis', 'sneaker'],
  zapato: ['zapato', 'bota', 'mocasin', 'sandalia'],
  accesorio: ['gorra', 'cinturon', 'bolsa', 'reloj', 'lentes', 'bufanda', 'accesorio', 'mochila'],
};

const COLORS: Record<string, string> = {
  negr: '#1c1c1c',
  blanc: '#f4f4f2',
  gris: '#8c8c8c',
  beige: '#d8c8ab',
  crema: '#ece3cf',
  cafe: '#6b4a32',
  marron: '#6b4a32',
  marino: '#1f2d4d',
  azul: '#3e68a8',
  celeste: '#9cc3e0',
  verde: '#4d7a52',
  oliva: '#6b6b3a',
  roj: '#b5322e',
  vino: '#6a1f2f',
  rosa: '#e2a2b1',
  morad: '#6d4a8c',
  lila: '#b9a3d1',
  amarill: '#e3bf47',
  mostaza: '#c1922f',
  naranja: '#d9772f',
};

const starts = (text: string, stems: string[]) =>
  plain(text)
    .split(/[^a-z0-9]+/)
    .some((w) => stems.some((s) => w.startsWith(s)));

export const guessCategory = (text: string) =>
  Object.keys(SYNONYMS).find((c) => starts(text, SYNONYMS[c])) || '';

export const guessColor = (text: string) =>
  COLORS[Object.keys(COLORS).find((c) => starts(text, [c])) || ''] || '';

const rgb = (hex: string) => (hex.match(/[a-f\d]{2}/gi) || []).map((x) => parseInt(x, 16));
const known = (g: Partial<Garment>) =>
  !!g.color_hex && (g.color_hex.toLowerCase() !== DEFAULT_HEX || !!g.color_nombre);

/** 0 a 1. Desde DUPLICATE se considera que ya tienes algo muy parecido. */
export const DUPLICATE = 0.68;

export function duplicateScore(a: Garment, b: Partial<Garment>) {
  if (a.categoria !== b.categoria) return 0;
  let score = 0.35;
  if (known(a) && known(b)) {
    const p = rgb(a.color_hex);
    const q = rgb(b.color_hex!);
    const distance = Math.sqrt(p.reduce((n, v, i) => n + (v - q[i]) ** 2, 0));
    // A partir de 180 de distancia ya son colores claramente distintos.
    score += 0.4 * Math.max(0, 1 - distance / 180);
  }
  // Las palabras de la propia categoría no cuentan: todas las playeras dicen "playera".
  const generic = SYNONYMS[a.categoria] || [];
  const own = words(`${a.nombre} ${a.tags.join(' ')}`).filter(
    (w) => !generic.some((g) => w.startsWith(g))
  );
  const other = words(`${b.nombre || ''} ${(b.tags || []).join(' ')}`);
  if (own.some((w) => other.includes(w))) score += 0.25;
  return score;
}

const GROUP: Record<string, string> = {
  playera: 'torso',
  camisa: 'torso',
  sudadera: 'capa',
  chamarra: 'capa',
  pantalon: 'piernas',
  short: 'piernas',
  tenis: 'pies',
  zapato: 'pies',
  accesorio: 'accesorio',
};

function tone(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  // Negros, blancos, grises, beiges y azul marino combinan con todo.
  if (max < 0.32 || d < 0.16) return { neutral: true, hue: 0 };
  const hue =
    max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { neutral: false, hue: hue * 60 };
}

/** Prendas de distinta parte del cuerpo cuyos colores no pelean. */
export function matches(
  a: Pick<Garment, 'categoria' | 'color_hex'>,
  b: Pick<Garment, 'categoria' | 'color_hex'>
) {
  const ga = GROUP[a.categoria];
  const gb = GROUP[b.categoria];
  if (!ga || !gb || ga === gb) return false;
  const p = tone(a.color_hex);
  const q = tone(b.color_hex);
  if (p.neutral || q.neutral) return true;
  const gap = Math.abs(p.hue - q.hue);
  const distance = Math.min(gap, 360 - gap);
  return distance <= 40 || distance >= 150;
}

/* ---------- Uso ---------- */

const FORGOTTEN_DAYS = 60;

export const usedToday = (g: Garment) =>
  !!g.ultimo_uso && new Date(g.ultimo_uso).toDateString() === new Date().toDateString();

export const isForgotten = (g: Garment) =>
  Date.now() - new Date(g.ultimo_uso || g.created_at).getTime() > FORGOTTEN_DAYS * 86_400_000;

export const costPerUse = (g: Garment) => Number(g.precio) / g.veces_usada;

/** Pesos: sin decimales si son cerrados, con dos si no. */
export const money = (n: number) =>
  n.toLocaleString('es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  });
export const uses = (n: number) => (n === 1 ? '1 uso' : `${n} usos`);
export const pieces = (n: number) => (n === 1 ? '1 prenda' : `${n} prendas`);
