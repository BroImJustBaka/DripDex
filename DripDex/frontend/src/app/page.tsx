'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Check, Layers, Plus, Search, Shirt, ShoppingBag } from 'lucide-react';
import BuyCheck from '@/components/BuyCheck';
import GarmentEditor from '@/components/GarmentEditor';
import Outfits from '@/components/Outfits';
import Stats from '@/components/Stats';
import { Notify, Photo, SkeletonGrid, StateBadge } from '@/components/ui';
import {
  CATEGORIES,
  Garment,
  STATES,
  listGarments,
  newGarment,
  pieces,
  plain,
  removeGarment,
  saveGarment,
  usedToday,
  uses,
} from '@/lib/data';

const TABS = [
  ['closet', 'Mi clóset', 'Clóset', Shirt],
  ['outfits', 'Outfits', 'Outfits', Layers],
  ['stats', 'Estadísticas', 'Datos', BarChart3],
  ['buy', '¿Me lo compro?', 'Comprar', ShoppingBag],
] as const;

type Tab = (typeof TABS)[number][0];

export default function Home() {
  const [items, setItems] = useState<Garment[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Tab>('closet');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [state, setState] = useState('');
  const [editing, setEditing] = useState<Garment | null>(null);
  const [notice, setNotice] = useState<{ text: string; undo?: () => void } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const notify = useCallback<Notify>((text, undo) => {
    clearTimeout(timer.current);
    setNotice({ text, undo });
    timer.current = setTimeout(() => setNotice(null), undo ? 7000 : 4000);
  }, []);

  const load = useCallback(async () => {
    try {
      setItems(await listGarments());
      setFailed(false);
    } catch (e) {
      console.error('No se pudo abrir el clóset:', e);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
    return () => clearTimeout(timer.current);
  }, [load]);

  /** Ejecuta un cambio, recarga y avisa si no se pudo guardar. */
  async function apply(change: () => Promise<unknown>) {
    try {
      await change();
      await load();
      return true;
    } catch (e) {
      console.error('No se pudo guardar:', e);
      notify('No se pudo guardar. Revisa el espacio disponible e inténtalo de nuevo.');
      return false;
    }
  }

  async function wear(garments: Garment[]) {
    const fresh = garments.filter((g) => !usedToday(g));
    const now = new Date().toISOString();
    const saveAll = (rows: Garment[]) => apply(() => Promise.all(rows.map(saveGarment)));
    const ok = await saveAll(
      fresh.map((g) => ({ ...g, veces_usada: g.veces_usada + 1, ultimo_uso: now }))
    );
    if (ok) {
      notify(fresh.length === 1 ? 'Uso registrado' : `Uso registrado en ${pieces(fresh.length)}`, () =>
        saveAll(fresh)
      );
    }
  }

  async function save(garment: Garment) {
    const ok = await apply(() => saveGarment(garment));
    if (ok) {
      setEditing(null);
      notify('Prenda guardada');
    }
    return ok;
  }

  async function remove(garment: Garment) {
    setEditing(null);
    if (await apply(() => removeGarment(garment.id))) {
      notify(`Se eliminó "${garment.nombre}"`, () => apply(() => saveGarment(garment)));
    }
  }

  const all = useMemo(() => items || [], [items]);

  // Número de archivo: el orden en que cada prenda entró al clóset.
  const numbers = useMemo(
    () => new Map(all.map((g, i) => [g.id, String(all.length - i).padStart(3, '0')] as const)),
    [all]
  );

  const shown = useMemo(() => {
    const terms = plain(search).split(/\s+/).filter(Boolean);
    return all.filter((g) => {
      const text = plain(
        [g.nombre, g.notas, g.color_nombre, CATEGORIES[g.categoria], ...g.tags].join(' ')
      );
      return (
        terms.every((t) => text.includes(t)) &&
        (!category || g.categoria === category) &&
        (!state || g.estado === state)
      );
    });
  }, [all, search, category, state]);

  const categories = Object.keys(CATEGORIES).filter(
    (c) => c === category || all.some((g) => g.categoria === c)
  );
  const filtering = !!(search || category || state);

  function clearFilters() {
    setSearch('');
    setCategory('');
    setState('');
  }

  const add = (categoria = 'otro') => setEditing(newGarment({ categoria }));

  function go(id: Tab) {
    setTab(id);
    window.scrollTo(0, 0);
  }

  return (
    <>
      <header className="masthead">
        <button className="brand" onClick={() => go('closet')} aria-label="DripDex, ir a mi clóset">
          DripDex
        </button>
        <nav className="nav" aria-label="Principal">
          {TABS.map(([id, label]) => (
            <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => go(id)}>
              {label}
            </button>
          ))}
        </nav>
        <button className="button solid" onClick={() => add()}>
          <Plus aria-hidden size={17} strokeWidth={1.5} /> Añadir prenda
        </button>
      </header>

      <main className="shell">
        {failed ? (
          <div className="empty" role="alert">
            <p className="empty-title">No pudimos abrir tu clóset</p>
            <p>El navegador bloqueó el almacenamiento. En modo privado suele pasar.</p>
            <button className="button solid" onClick={load}>
              Reintentar
            </button>
          </div>
        ) : !items ? (
          <section aria-busy="true" aria-label="Cargando tu clóset">
            <h1>Mi clóset</h1>
            <SkeletonGrid />
          </section>
        ) : (
          <>
            {tab === 'closet' && (
              <section>
                <div className="heading">
                  <h1>Mi clóset</h1>
                  {all.length > 0 && (
                    <p className="muted" role="status">
                      {filtering ? `${shown.length} de ${pieces(all.length)}` : pieces(all.length)}
                    </p>
                  )}
                </div>

                {all.length === 0 ? (
                  <div className="starter">
                    <p className="lede">
                      Empieza por lo que más te pones. Una foto basta: DripDex le quita el fondo y
                      completa los datos.
                    </p>
                    <div className="starter-frames">
                      {['playera', 'pantalon', 'tenis'].map((c) => (
                        <button key={c} onClick={() => add(c)}>
                          <Plus aria-hidden size={22} strokeWidth={1.25} />
                          {CATEGORIES[c]}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="filters">
                      <label className="search">
                        <Search aria-hidden size={17} strokeWidth={1.5} />
                        <span className="sr-only">Buscar en tu clóset</span>
                        <input
                          type="search"
                          placeholder="Buscar"
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                        />
                      </label>
                      <div className="chips" role="group" aria-label="Categoría">
                        {['', ...categories].map((c) => (
                          <button
                            key={c || 'todas'}
                            aria-pressed={category === c}
                            onClick={() => setCategory(c)}
                          >
                            {c ? CATEGORIES[c] : 'Todas'}
                          </button>
                        ))}
                      </div>
                      <label className="state-filter">
                        <span className="sr-only">Estado</span>
                        <select value={state} onChange={(e) => setState(e.target.value)}>
                          <option value="">Estado</option>
                          {Object.entries(STATES).map(([id, label]) => (
                            <option key={id} value={id}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    {shown.length ? (
                      <div className={`grid closet${!filtering && shown.length > 4 ? ' lead' : ''}`}>
                        {shown.map((g) => {
                          const today = usedToday(g);
                          return (
                            <article className="card" key={g.id}>
                              <button
                                className="card-open"
                                onClick={() => setEditing(g)}
                                aria-label={`Editar ${g.nombre}`}
                              >
                                <Photo garment={g} alt="" />
                              </button>
                              <div className="caption">
                                <div className="caption-top">
                                  <span className="number">{numbers.get(g.id)}</span>
                                  <StateBadge garment={g} />
                                </div>
                                <h2 className="name">{g.nombre}</h2>
                                <p className="muted meta">
                                  <span
                                    className="swatch"
                                    style={{ background: g.color_hex }}
                                    title={g.color_nombre || g.color_hex}
                                  />
                                  {CATEGORIES[g.categoria]}, {uses(g.veces_usada)}
                                </p>
                              </div>
                              <button className="wear" disabled={today} onClick={() => wear([g])}>
                                {today && <Check aria-hidden size={15} strokeWidth={1.75} />}
                                {today ? 'Usada hoy' : 'Me la puse hoy'}
                              </button>
                            </article>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="empty">
                        <p className="empty-title">Nada con esos filtros</p>
                        <button className="button" onClick={clearFilters}>
                          Ver todo el clóset
                        </button>
                      </div>
                    )}
                  </>
                )}
              </section>
            )}

            {tab === 'outfits' && (
              <Outfits items={all} onWear={wear} onAdd={() => add()} notify={notify} />
            )}
            {tab === 'stats' && (
              <Stats
                items={all}
                onOpen={setEditing}
                onAdd={() => add()}
                onFilter={(estado) => {
                  clearFilters();
                  setState(estado);
                  go('closet');
                }}
              />
            )}
            {tab === 'buy' && <BuyCheck items={all} onOpen={setEditing} />}
          </>
        )}
      </main>

      <nav className="tabbar" aria-label="Principal">
        {TABS.map(([id, , label, Icon]) => (
          <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => go(id)}>
            <Icon aria-hidden size={21} strokeWidth={1.5} />
            {label}
          </button>
        ))}
      </nav>

      <div className="toast-area" role="status">
        {notice && (
          <div className="toast">
            {notice.text}
            {notice.undo && (
              <button
                onClick={() => {
                  notice.undo?.();
                  setNotice(null);
                }}
              >
                Deshacer
              </button>
            )}
          </div>
        )}
      </div>

      {editing && (
        <GarmentEditor
          key={editing.id}
          initial={editing}
          items={all}
          onSave={save}
          onDelete={remove}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
