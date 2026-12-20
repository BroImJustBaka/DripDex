'use client';
import { useEffect, useMemo, useState } from 'react';
import { Shirt, Plus, Search, Camera, Trash2, X } from 'lucide-react';
import {
  Garment,
  listGarments,
  newGarment,
  saveGarment,
  removeGarment,
  optimizeImage,
  duplicateScore,
  matches,
} from '@/lib/data';

const cats = [
  'playera',
  'camisa',
  'sudadera',
  'chamarra',
  'pantalon',
  'short',
  'tenis',
  'zapato',
  'accesorio',
  'otro',
];

export default function Home() {
  const [items, setItems] = useState<Garment[]>([]);
  const [tab, setTab] = useState('closet');
  const [search, S] = useState('');
  const [cat, C] = useState('');
  const [state, F] = useState('');
  const [editing, E] = useState<Garment | null>(null);
  const [busy, B] = useState(false);
  const [query, Q] = useState('');
  const [outfit, O] = useState<Garment[]>([]);
  const [notice, N] = useState('');
  const [storeResults, setStoreResults] = useState<any[]>([]);
  const [searchingStores, setSearchingStores] = useState(false);

  useEffect(() => {
    listGarments().then(setItems);
  }, []);

  const shown = useMemo(
    () =>
      items.filter(
        (x) =>
          (!search ||
            [x.nombre, x.notas, ...x.tags]
              .join(' ')
              .toLowerCase()
              .includes(search.toLowerCase())) &&
          (!cat || x.categoria === cat) &&
          (!state || x.estado === state)
      ),
    [items, search, cat, state]
  );

  async function persist(x: Garment) {
    await saveGarment(x);
    setItems(await listGarments());
    E(null);
  }

  async function usage(x: Garment) {
    const now = new Date().toISOString();
    await persist({ ...x, veces_usada: x.veces_usada + 1, ultimo_uso: now });
    if ((window as any).supabase) {
    }
    N('Uso registrado hoy');
  }

  async function image(file?: File) {
    if (!file || !editing) return;
    B(true);
    try {
      let url = await optimizeImage(file);
      try {
        const imgrem = (await import('@imgly/background-removal')).removeBackground;
        const blob = await imgrem(file);
        url = URL.createObjectURL(blob);
      } catch {}
      E({ ...editing, imagen_url: url, imagen_origen: 'galeria' });
    } catch {
      N('No se pudo procesar esa imagen');
    } finally {
      B(false);
    }
  }

  function create() {
    E(newGarment({}));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const duplicates = items.filter(
      (x) => x.id !== editing.id && duplicateScore(x, editing) > 0.68
    );
    if (
      duplicates.length &&
      !confirm(`Hay ${duplicates.length} prendas parecidas. ¿Guardar de todos modos?`)
    )
      return;
    await persist(editing);
    N('Prenda guardada');
  }

async function searchStores() {
  if (!query.trim()) return N('Describe la prenda que buscas');
  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '');
  if (!apiUrl) return N('Falta configurar NEXT_PUBLIC_API_URL en Vercel');

  setSearchingStores(true);
  try {
    const res = await fetch(`${apiUrl}/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: query }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const results = Array.isArray(data)
      ? data
      : data.results || data.items || [];
    setStoreResults(results);
    if (!results.length) N('No se encontraron resultados en tiendas');
  } catch {
    N('No se pudo conectar con el backend');
  } finally {
    setSearchingStores(false);
  }
}

  return (
    <main className="shell">
      <header className="top">
        <div className="brand">
          MiClóset<span> / tu guardarropa</span>
        </div>
        <div className="muted">{items.length} prendas</div>
      </header>

      <nav className="nav">
        {[
          ['closet', 'Mi clóset'],
          ['outfits', 'Outfits'],
          ['stats', 'Estadísticas'],
          ['buy', '¿Me lo compro?'],
        ].map(([id, label]) => (
          <button
            key={id}
            className={tab === id ? 'active' : ''}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === 'closet' && (
        <>
          <section className="heading">
            <div>
              <h1>Tu guardarropa</h1>
              <div className="sub">Piezas que cuentan tu historia.</div>
            </div>
            <button className="solid row" onClick={create}>
              <Plus size={17} /> Añadir prenda
            </button>
          </section>

          <div className="filters">
            <div className="row">
              <Search size={17} />
              <input
                placeholder="Buscar prendas, notas o tags"
                value={search}
                onChange={(e) => S(e.target.value)}
              />
            </div>
            <select value={cat} onChange={(e) => C(e.target.value)}>
              <option value="">Categorías</option>
              {cats.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <select value={state} onChange={(e) => F(e.target.value)}>
              <option value="">Todos los estados</option>
              <option value="en_closet">En clóset</option>
              <option value="en_lavadora">En lavadora</option>
              <option value="prestada">Prestada</option>
            </select>
          </div>

          {shown.length ? (
            <div className="grid">
              {shown.map((x) => (
                <article className="card" key={x.id}>
                  <div className="photo" onClick={() => E(x)}>
                    {x.imagen_url ? (
                      <img src={x.imagen_url} alt={x.nombre} />
                    ) : (
                      <Shirt size={34} />
                    )}
                  </div>
                  <div className="cardbody">
                    <div className="row spread">
                      <h3>{x.nombre}</h3>
                      <span
                        style={{
                          background: x.color_hex,
                          width: 14,
                          height: 14,
                          borderRadius: '50%',
                          border: '1px solid #ddd',
                        }}
                      />
                    </div>
                    <div className="muted">
                      {x.categoria} · {x.estado.replace('_', ' ')}
                    </div>
                    <div className="row spread" style={{ marginTop: 12 }}>
                      <button className="smallbtn" onClick={() => usage(x)}>
                        Me la puse hoy
                      </button>
                      <button className="smallbtn" onClick={() => E(x)}>
                        Editar
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty">
              Aún no hay prendas. Añade la primera para empezar.
            </div>
          )}
        </>
      )}

      {tab === 'stats' && (
        <>
          <section className="heading">
            <div>
              <h1>Estadísticas</h1>
              <div className="sub">El valor real de lo que ya tienes.</div>
            </div>
          </section>
          <div className="stats">
            <div className="stat">
              Prendas<strong>{items.length}</strong>
            </div>
            <div className="stat">
              Valor del clóset
              <strong>
                ${items.reduce((s, x) => s + Number(x.precio || 0), 0).toFixed(2)}
              </strong>
            </div>
            <div className="stat">
              Más usada
              <strong>
                {[...items].sort((a, b) => b.veces_usada - a.veces_usada)[0]?.nombre ||
                  '—'}
              </strong>
            </div>
            <div className="stat">
              Olvidadas
              <strong>{items.filter((x) => x.veces_usada <= 1).length}</strong>
            </div>
            <div className="stat">
              En lavadora
              <strong>
                {items.filter((x) => x.estado === 'en_lavadora').length}
              </strong>
            </div>
            <div className="stat">
              Prestadas
              <strong>{items.filter((x) => x.estado === 'prestada').length}</strong>
            </div>
          </div>
          <h2>Mejor costo por uso</h2>
          {[...items]
            .filter((x) => x.precio > 0)
            .sort(
              (a, b) =>
                a.precio / Math.max(a.veces_usada, 1) -
                b.precio / Math.max(b.veces_usada, 1)
            )
            .slice(0, 5)
            .map((x) => (
              <p key={x.id}>
                {x.nombre} — ${(x.precio / Math.max(x.veces_usada, 1)).toFixed(2)} / uso
              </p>
            ))}
        </>
      )}

      {tab === 'outfits' && (
        <>
          <section className="heading">
            <div>
              <h1>Armador de outfits</h1>
              <div className="sub">
                Arrastra prendas al lienzo y organiza tu combinación.
              </div>
            </div>
            <button
              className="solid"
              onClick={() => {
                const n = prompt('Nombre del outfit');
                if (n) {
                  localStorage.setItem(
                    'micloset-outfit',
                    JSON.stringify({ n, ids: outfit.map((x) => x.id) })
                  );
                  N('Outfit guardado');
                }
              }}
            >
              Guardar outfit
            </button>
          </section>
          <div className="outfit">
            <div className="wardrobe">
              {items.map((x) => (
                <button
                  className="card"
                  key={x.id}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('id', x.id)}
                  onClick={() => O([...outfit, x])}
                  style={{ minWidth: 90 }}
                >
                  <div className="photo">
                    {x.imagen_url ? <img src={x.imagen_url} alt="" /> : <Shirt />}
                  </div>
                  <small>{x.nombre}</small>
                </button>
              ))}
            </div>
            <div
              className="canvas"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const x = items.find((i) => i.id === e.dataTransfer.getData('id'));
                if (x) O([...outfit, x]);
              }}
            >
              {outfit.map((x, i) => (
                <img
                  key={`${x.id}-${i}`}
                  src={x.imagen_url || '/icon.svg'}
                  alt={x.nombre}
                  style={{
                    left: `${10 + (i % 3) * 30}%`,
                    top: `${8 + Math.floor(i / 3) * 32}%`,
                    zIndex: i,
                  }}
                  onClick={() => O(outfit.filter((_, j) => j !== i))}
                />
              ))}
            </div>
          </div>
          <p className="muted">
            Toca una prenda del lienzo para quitarla. Seleccionadas: {outfit.length}
          </p>
          <button
            className="solid"
            onClick={async () => {
              for (const x of outfit) await usage(x);
              N('Outfit usado hoy');
            }}
          >
            Usar este outfit hoy
          </button>
        </>
      )}

      {tab === 'buy' && (
        <>
          <section className="heading">
            <div>
              <h1>¿Me lo compro?</h1>
              <div className="sub">
                Comprueba si tienes prendas parecidas y qué combina con ellas.
              </div>
            </div>
          </section>

          <div className="filters">
            <input
              placeholder="Describe la prenda que buscas"
              value={query}
              onChange={(e) => Q(e.target.value)}
            />
            <button
              className="solid"
              onClick={searchStores}
              disabled={searchingStores}
            >
              {searchingStores ? 'Buscando…' : 'Buscar en tiendas'}
            </button>
          </div>

          {storeResults.length > 0 && (
            <>
              <h2>Resultados en tiendas</h2>
              <div className="grid" style={{ marginBottom: 20 }}>
                {storeResults.map((item, i) => (
                  <a
                    className="card cardbody"
                    key={i}
                    href={item.url || item.link || '#'}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <b>{item.title || item.nombre}</b>
                    {item.price && <div className="muted">{item.price}</div>}
                  </a>
                ))}
              </div>
            </>
          )}

          <div className="grid">
            {items
              .filter(
                (x) =>
                  query &&
                  query
                    .toLowerCase()
                    .split(' ')
                    .some((w) => w.length > 3 && x.nombre.toLowerCase().includes(w))
              )
              .map((x) => (
                <div className="card cardbody" key={x.id}>
                  Ya tienes algo parecido: <b>{x.nombre}</b>
                </div>
              ))}
          </div>

          <h2>Combina con tus prendas</h2>
          <div className="grid">
            {items.map((x) => (
              <div className="card cardbody" key={x.id}>
                <b>{x.nombre}</b>
                <div className="muted">
                  Combina con:{' '}
                  {items
                    .filter((y) => y.id !== x.id && matches(x, y))
                    .slice(0, 4)
                    .map((y) => y.nombre)
                    .join(', ') || '—'}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="closetnav">
        {[
          ['closet', 'Clóset'],
          ['outfits', 'Outfits'],
          ['stats', 'Datos'],
          ['buy', 'Compra'],
        ].map(([i, l]) => (
          <button key={i} onClick={() => setTab(i)}>
            <Shirt size={19} />
            {l}
          </button>
        ))}
      </div>

      {notice && (
        <div
          onClick={() => N('')}
          style={{
            position: 'fixed',
            bottom: 75,
            right: 20,
            background: '#20201f',
            color: 'white',
            padding: '12px 18px',
            borderRadius: 12,
            zIndex: 7,
          }}
        >
          {notice}
        </div>
      )}

      {editing && (
        <div className="modalback" onClick={() => E(null)}>
          <form
            className="modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={submit}
          >
            <div className="row spread">
              <h2>
                {editing.nombre === 'Nueva prenda'
                  ? 'Añadir prenda'
                  : 'Editar prenda'}
              </h2>
              <button
                type="button"
                className="smallbtn"
                onClick={() => E(null)}
              >
                <X />
              </button>
            </div>
            <div
              className="photo"
              style={{ borderRadius: 12, marginBottom: 14, position: 'relative' }}
            >
              {editing.imagen_url ? (
                <img src={editing.imagen_url} alt="prenda" />
              ) : (
                <Camera />
              )}
              {busy && <span>Procesando imagen…</span>}
            </div>
            <div className="row" style={{ marginBottom: 14 }}>
              <label className="smallbtn">
                Cámara o galería
                <input
                  hidden
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => image(e.target.files?.[0])}
                />
              </label>
              {editing.imagen_url && (
                <button
                  className="smallbtn"
                  type="button"
                  onClick={() => E({ ...editing, imagen_url: '' })}
                >
                  Quitar foto
                </button>
              )}
            </div>
            <div className="formgrid">
              <label className="fieldwrap">
                Nombre
                <input
                  className="field"
                  required
                  value={editing.nombre}
                  onChange={(e) => E({ ...editing, nombre: e.target.value })}
                />
              </label>
              <label className="fieldwrap">
                Categoría
                <select
                  className="field"
                  value={editing.categoria}
                  onChange={(e) => E({ ...editing, categoria: e.target.value })}
                >
                  {cats.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="fieldwrap">
                Color
                <input
                  className="field"
                  value={editing.color_nombre}
                  onChange={(e) =>
                    E({ ...editing, color_nombre: e.target.value })
                  }
                />
              </label>
              <label className="fieldwrap">
                Color HEX
                <input
                  className="field"
                  type="color"
                  value={editing.color_hex}
                  onChange={(e) => E({ ...editing, color_hex: e.target.value })}
                />
              </label>
              <label className="fieldwrap">
                Precio
                <input
                  className="field"
                  type="number"
                  min="0"
                  step=".01"
                  value={editing.precio}
                  onChange={(e) => E({ ...editing, precio: +e.target.value })}
                />
              </label>
              <label className="fieldwrap">
                Estado
                <select
                  className="field"
                  value={editing.estado}
                  onChange={(e) => E({ ...editing, estado: e.target.value })}
                >
                  <option value="en_closet">En clóset</option>
                  <option value="en_lavadora">En lavadora</option>
                  <option value="prestada">Prestada</option>
                </select>
              </label>
              <label className="fieldwrap full">
                Tags
                <input
                  className="field"
                  value={editing.tags.join(', ')}
                  onChange={(e) =>
                    E({
                      ...editing,
                      tags: e.target.value
                        .split(',')
                        .map((t) => t.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </label>
              <label className="fieldwrap full">
                Notas
                <textarea
                  className="field"
                  value={editing.notas || ''}
                  onChange={(e) => E({ ...editing, notas: e.target.value })}
                />
              </label>
            </div>
            <div className="row spread" style={{ marginTop: 18 }}>
              {items.some((x) => x.id === editing.id) && (
                <button
                  type="button"
                  className="smallbtn"
                  onClick={async () => {
                    await removeGarment(editing.id);
                    setItems(await listGarments());
                    E(null);
                  }}
                >
                  <Trash2 size={17} /> Eliminar
                </button>
              )}
              <button className="solid" disabled={busy}>
                Guardar prenda
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
