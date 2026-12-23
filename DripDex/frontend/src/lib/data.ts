import { SupabaseClient, createClient } from '@supabase/supabase-js';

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

/** Lo que traía el enlace del correo. Se lee antes de que Supabase limpie la URL. */
export const linkParams = new URLSearchParams(
  typeof window === 'undefined' ? '' : window.location.hash.slice(1)
);

export const SESSION_KEY = 'dripdex-sesion';
export const supabase =
  url && key ? createClient(url, key, { auth: { storageKey: SESSION_KEY } }) : null;

/** Cliente sin memoria, para comprobar la contraseña sin tocar la sesión abierta. */
export const passwordClient = () =>
  createClient(url!, key!, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: 'dripdex-comprobar',
    },
  });

/** Dueño de los datos: el id de la cuenta, o null para guardar solo en este navegador. */
let owner: string | null = null;
export function setOwner(id: string | null) {
  if (owner === id) return;
  owner = id;
  photoPaths.clear();
  unloaded.clear();
}

function openStore(name: string, storeName: string, options?: IDBObjectStoreParameters) {
  let opening: Promise<IDBDatabase> | null = null;
  const open = () =>
    (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(storeName, options);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch((e) => {
      opening = null;
      throw e;
    }));
  return async <T>(
    mode: IDBTransactionMode,
    run: (s: IDBObjectStore) => IDBRequest<T> | void
  ): Promise<T | undefined> => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const req = run(tx.objectStore(storeName));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  };
}

// IndexedDB y no localStorage: las fotos llenarían sus 5 MB con unas decenas de prendas.
const local = openStore('dripdex', 'prendas', { keyPath: 'id' });
/** Copia de la cuenta en este dispositivo: abre rápido y sin conexión. Se borra al salir. */
const cache = openStore('dripdex-cache', 'kv');

const readCache = <T>(k: string) =>
  cache<T>('readonly', (s) => s.get(k)).catch(() => undefined);
const writeCache = (k: string, value: unknown) =>
  cache('readwrite', (s) => {
    s.put(value, k);
  }).catch(() => {});
export const clearCache = () =>
  cache('readwrite', (s) => {
    s.clear();
  }).catch(() => {});

/* Fotos en la nube: la tabla guarda la ruta y el archivo vive en un bucket privado. */

const BUCKET = 'prendas-images';
const photoPaths = new Map<string, string>();
/** Prendas cuya foto existe en la nube pero no se pudo descargar: no hay que borrarla. */
const unloaded = new Set<string>();
const isPath = (s?: string | null): s is string => !!s && !/^(data|https?|blob):/.test(s);
const photoKey = (path: string) => `foto:${path}`;

async function toDataUrl(source: string): Promise<string> {
  const res = await fetch(source);
  if (!res.ok) throw new Error('No se pudo descargar la foto');
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function decodeDataUrl(dataUrl: string): Blob {
  const [head, body] = dataUrl.split(',');
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: head.slice(5).split(';')[0] });
}

export async function uploadPhoto(db: SupabaseClient, uid: string, name: string, dataUrl: string) {
  const blob = decodeDataUrl(dataUrl);
  const path = `${uid}/${name}-${Date.now()}.${blob.type.split('/')[1]}`;
  const { error } = await db.storage
    .from(BUCKET)
    .upload(path, blob, { contentType: blob.type, cacheControl: '31536000' });
  if (error) throw error;
  await writeCache(photoKey(path), dataUrl);
  return path;
}

export async function deletePhotos(paths: string[]) {
  const own = paths.filter(isPath);
  if (!own.length) return;
  cache('readwrite', (s) => own.forEach((p) => s.delete(photoKey(p)))).catch(() => {});
  const { error } = await supabase!.storage.from(BUCKET).remove(own);
  if (error) console.warn('No se pudo borrar una foto:', error);
}

export async function listPhotos(uid: string): Promise<string[]> {
  const { data } = await supabase!.storage.from(BUCKET).list(uid, { limit: 1000 });
  return (data || []).map((f) => `${uid}/${f.name}`);
}

/** Resuelve rutas a imágenes: del dispositivo si ya están, o con un enlace temporal. */
export async function resolvePhotos(paths: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  await Promise.all(
    paths.map(async (p) => {
      const saved = await readCache<string>(photoKey(p));
      if (saved) found.set(p, saved);
    })
  );
  const missing = paths.filter((p) => !found.has(p));
  if (missing.length && supabase) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(missing, 3600);
    const links: [string, string][] = [];
    data?.forEach((d) => d.path && d.signedUrl && links.push([d.path, d.signedUrl]));
    links.forEach(([p, link]) => found.set(p, link));
    const holder = owner;
    // Se guardan de a poco para la próxima vez, sin retrasar la pantalla.
    (async () => {
      for (const [p, link] of links) {
        const dataUrl = await toDataUrl(link).catch(() => null);
        if (owner !== holder) return;
        if (dataUrl) await writeCache(photoKey(p), dataUrl);
      }
    })();
  }
  return found;
}

const COLUMNS =
  'id,nombre,categoria,color_nombre,color_hex,temporada,ocasion,tags,estado,prestada_a,precio,veces_usada,ultimo_uso,imagen_url,imagen_origen,tienda_url,notas,created_at';

async function listCloud(uid: string): Promise<{ rows: Garment[]; offline: boolean }> {
  // Sin red no tiene caso esperar los reintentos: se abre la copia del dispositivo.
  const { data, error } = navigator.onLine
    ? await supabase!.from('prendas').select(COLUMNS).order('created_at', { ascending: false })
    : { data: null, error: new Error('Sin conexión') };
  const rows = error
    ? await readCache<Garment[]>(`filas:${uid}`)
    : (data as unknown as Garment[]);
  if (!rows) throw error;
  if (!error) {
    await writeCache(`filas:${uid}`, rows);
    // Deja también los outfits en el dispositivo, para abrirlos sin conexión.
    listOutfits().catch(() => {});
  }
  const photos = await resolvePhotos(rows.map((r) => r.imagen_url).filter(isPath));
  if (owner !== uid) throw new Error('La cuenta cambió durante la carga');
  return {
    offline: !!error,
    rows: rows.map((r) => {
      if (!isPath(r.imagen_url)) return { ...r, imagen_url: r.imagen_url || '' };
      const photo = photos.get(r.imagen_url) || '';
      photoPaths.set(r.id, r.imagen_url);
      if (photo) unloaded.delete(r.id);
      else unloaded.add(r.id);
      return { ...r, imagen_url: photo };
    }),
  };
}

async function saveCloud(uid: string, g: Garment) {
  const db = supabase!;
  const old = photoPaths.get(g.id);
  let path = old || '';
  if (g.imagen_url.startsWith('data:')) {
    const same = old && (await readCache<string>(photoKey(old))) === g.imagen_url;
    if (!same) path = await uploadPhoto(db, uid, g.id, g.imagen_url);
  } else if (!g.imagen_url && !unloaded.has(g.id)) {
    path = '';
  } else if (g.imagen_url && !old) {
    path = g.imagen_url;
  }
  const row: Record<string, unknown> = {};
  COLUMNS.split(',').forEach((c) => (row[c] = g[c as keyof Garment] ?? null));
  // Las prendas de versiones anteriores pueden traer campos vacíos que la tabla rechaza.
  Object.assign(row, {
    user_id: uid,
    imagen_url: path,
    imagen_origen: g.imagen_origen || null,
    temporada: g.temporada || [],
    ocasion: g.ocasion || [],
    tags: g.tags || [],
    precio: Number(g.precio) || 0,
    veces_usada: g.veces_usada || 0,
    ultimo_uso: g.ultimo_uso || null,
  });
  const { error } = await db.from('prendas').upsert(row);
  if (error) {
    if (path && path !== old) deletePhotos([path]);
    throw error;
  }
  unloaded.delete(g.id);
  if (isPath(path)) photoPaths.set(g.id, path);
  else photoPaths.delete(g.id);
  if (old && old !== path) deletePhotos([old]);
}

/** Pasa a IndexedDB las prendas guardadas con el nombre anterior de la app. */
const LEGACY_ITEMS = 'micloset-items';
async function migrateLegacy() {
  const saved = localStorage.getItem(LEGACY_ITEMS);
  if (!saved) return;
  let rows: Garment[] = [];
  try {
    rows = JSON.parse(saved);
  } catch {
    return;
  }
  await local('readwrite', (s) => {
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

async function listLocal(): Promise<Garment[]> {
  await migrateLegacy();
  const rows = (await local<Garment[]>('readonly', (s) => s.getAll())) || [];
  return rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function listGarments(): Promise<{ rows: Garment[]; offline: boolean }> {
  return owner ? listCloud(owner) : { rows: await listLocal(), offline: false };
}

export async function saveGarment(row: Garment) {
  if (owner) return saveCloud(owner, row);
  await local('readwrite', (s) => {
    s.put(row);
  });
  navigator.storage?.persist?.().catch(() => {});
}

/** Devuelve la prenda con su foto completa, para poder deshacer. */
export async function removeGarment(g: Garment): Promise<Garment> {
  if (!owner) {
    await local('readwrite', (s) => {
      s.delete(g.id);
    });
    return g;
  }
  const copy = /^https?:/.test(g.imagen_url)
    ? { ...g, imagen_url: await toDataUrl(g.imagen_url).catch(() => '') }
    : g;
  const { error } = await supabase!.from('prendas').delete().eq('id', g.id);
  if (error) throw error;
  const path = photoPaths.get(g.id);
  photoPaths.delete(g.id);
  if (path) deletePhotos([path]);
  return copy;
}

/** Prendas guardadas en este navegador antes de tener cuenta. */
export const countLocal = () => listLocal().then((rows) => rows.length);

/** Sube a la cuenta lo que estaba solo en este navegador. Cada prenda se quita de aquí
 *  hasta que la nube confirma que la recibió, así que se puede reintentar. */
export async function importLocal(onProgress: (done: number, total: number) => void) {
  if (!owner) throw new Error('Inicia sesión para importar');
  const uid = owner;
  const rows = await listLocal();
  let done = 0;
  onProgress(0, rows.length);
  for (const g of rows) {
    await saveCloud(uid, g);
    await local('readwrite', (s) => {
      s.delete(g.id);
    });
    onProgress(++done, rows.length);
  }
  const outfits = localOutfits();
  for (const o of outfits) {
    await saveOutfit(o.id === 'anterior' ? { ...o, id: crypto.randomUUID() } : o);
  }
  localStorage.removeItem(OUTFITS);
  localStorage.removeItem(LEGACY_OUTFIT);
  return rows.length;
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

function localOutfits(): Outfit[] {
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

function writeOutfits(rows: Outfit[]) {
  localStorage.setItem(OUTFITS, JSON.stringify(rows));
  localStorage.removeItem(LEGACY_OUTFIT);
}

export async function listOutfits(): Promise<Outfit[]> {
  if (!owner) return localOutfits();
  const uid = owner;
  const { data, error } = navigator.onLine
    ? await supabase!
        .from('outfits')
        .select('id,nombre,piezas:layout_json,created_at')
        .order('created_at', { ascending: false })
    : { data: null, error: new Error('Sin conexión') };
  const rows = error ? await readCache<Outfit[]>(`outfits:${uid}`) : (data as Outfit[]);
  if (!rows) throw error;
  if (!error) await writeCache(`outfits:${uid}`, rows);
  return rows;
}

export async function saveOutfit(o: Outfit) {
  if (!owner) {
    const rows = localOutfits();
    return writeOutfits(
      rows.some((x) => x.id === o.id) ? rows.map((x) => (x.id === o.id ? o : x)) : [o, ...rows]
    );
  }
  const { error } = await supabase!.from('outfits').upsert({
    id: o.id,
    user_id: owner,
    nombre: o.nombre,
    layout_json: o.piezas,
    created_at: o.created_at,
  });
  if (error) throw error;
}

export async function removeOutfit(id: string) {
  if (!owner) return writeOutfits(localOutfits().filter((o) => o.id !== id));
  const { error } = await supabase!.from('outfits').delete().eq('id', id);
  if (error) throw error;
}

/** Descarga una copia legible de todo, con las fotos incluidas. */
export async function exportCloset(items: Garment[]) {
  const prendas = [];
  for (const g of items) {
    const photo = /^https?:/.test(g.imagen_url)
      ? await toDataUrl(g.imagen_url).catch(() => g.imagen_url)
      : g.imagen_url;
    prendas.push({ ...g, imagen_url: photo });
  }
  const file = new Blob([JSON.stringify({ prendas, outfits: await listOutfits() }, null, 2)], {
    type: 'application/json',
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = `dripdex-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** Deja solo campos conocidos y válidos: el archivo pudo editarse a mano. */
function cleanGarment(raw: Partial<Garment>): Garment | null {
  if (!raw || typeof raw.nombre !== 'string' || !UUID.test(raw.id || '')) return null;
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  const list = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  const amount = (v: unknown) => Math.max(0, Number(v) || 0);
  const date = (v: unknown) => (Date.parse(text(v)) ? new Date(text(v)).toISOString() : null);
  return {
    id: raw.id!,
    nombre: raw.nombre,
    categoria: Object.hasOwn(CATEGORIES, text(raw.categoria)) ? raw.categoria! : 'otro',
    color_nombre: text(raw.color_nombre),
    color_hex: /^#[\da-f]{6}$/i.test(text(raw.color_hex)) ? raw.color_hex! : DEFAULT_HEX,
    temporada: list(raw.temporada),
    ocasion: list(raw.ocasion),
    tags: list(raw.tags),
    estado: Object.hasOwn(STATES, text(raw.estado)) ? raw.estado! : 'en_closet',
    prestada_a: text(raw.prestada_a) || null,
    precio: amount(raw.precio),
    veces_usada: Math.floor(amount(raw.veces_usada)),
    ultimo_uso: date(raw.ultimo_uso),
    imagen_url: /^(data:image\/(webp|png|jpeg);base64,|https:\/\/)/.test(text(raw.imagen_url))
      ? raw.imagen_url!
      : '',
    imagen_origen: [CUTOUT, 'tienda_web'].includes(text(raw.imagen_origen))
      ? raw.imagen_origen!
      : 'galeria',
    tienda_url: /^https?:\/\//.test(text(raw.tienda_url)) ? raw.tienda_url : null,
    notas: text(raw.notas) || null,
    created_at: date(raw.created_at) || new Date().toISOString(),
  };
}

/** Carga un archivo de "Descargar copia". Lo que ya está en el clóset no se toca. */
export async function restoreCloset(
  file: File,
  items: Garment[],
  onProgress: (done: number, total: number) => void
): Promise<number> {
  let copy: { prendas?: Partial<Garment>[]; outfits?: Outfit[] } | null = null;
  try {
    copy = JSON.parse(await file.text());
  } catch {
    // Se avisa abajo, igual que con un JSON de otra cosa.
  }
  if (!Array.isArray(copy?.prendas)) throw new Error('ese archivo no es una copia de DripDex');
  const have = new Set(items.map((g) => g.id));
  const rows = copy.prendas
    .map(cleanGarment)
    .filter((g): g is Garment => !!g && !have.has(g.id));
  let done = 0;
  for (const g of rows) {
    onProgress(done, rows.length);
    await saveGarment(g);
    done++;
  }
  const saved = new Set((await listOutfits()).map((o) => o.id));
  for (const o of Array.isArray(copy.outfits) ? copy.outfits : []) {
    if (!UUID.test(o?.id) || saved.has(o.id) || !Array.isArray(o.piezas)) continue;
    await saveOutfit({
      id: o.id,
      nombre: String(o.nombre),
      piezas: o.piezas.map((p) => ({
        key: String(p.key),
        id: String(p.id),
        x: Number(p.x) || 0,
        y: Number(p.y) || 0,
        w: Number(p.w) || 30,
      })),
      created_at: Date.parse(o.created_at) ? o.created_at : new Date().toISOString(),
    });
  }
  return done;
}

/** Recorte cuadrado al centro, para la foto de perfil. */
export async function squareImage(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 400;
  canvas
    .getContext('2d')!
    .drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 400, 400);
  return canvas.toDataURL('image/webp', 0.85);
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
    const token = (await supabase?.auth.getSession())?.data.session?.access_token;
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const res = await fetch(API + path, { ...init, headers, signal: controller.signal });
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
