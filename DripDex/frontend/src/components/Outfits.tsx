'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpToLine, Minus, Plus, Trash2 } from 'lucide-react';
import {
  Garment,
  Outfit,
  Piece,
  listOutfits,
  removeOutfit,
  saveOutfit,
  pieces as countPieces,
  placePiece,
  usedToday,
} from '@/lib/data';
import { Notify, Photo } from './ui';

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function PieceImage({ garment }: { garment: Garment }) {
  return garment.imagen_url ? (
    <img src={garment.imagen_url} alt={garment.nombre} draggable={false} />
  ) : (
    <span className="piece-blank" style={{ borderColor: garment.color_hex }}>
      {garment.nombre}
    </span>
  );
}

const place = (p: Piece) => ({ left: `${p.x}%`, top: `${p.y}%`, width: `${p.w}%` });

type Props = {
  items: Garment[];
  onWear: (garments: Garment[]) => Promise<void>;
  onAdd: () => void;
  notify: Notify;
};

export default function Outfits({ items, onWear, onAdd, notify }: Props) {
  const canvas = useRef<HTMLDivElement>(null);
  const grab = useRef<{ key: string; dx: number; dy: number } | null>(null);
  const [outfits, setOutfits] = useState<Outfit[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [board, setBoard] = useState<Piece[]>([]);
  const [selected, setSelected] = useState<string | null>(null);

  // Cada recarga del clóset trae también los outfits hechos en otro dispositivo.
  useEffect(() => {
    let current = true;
    listOutfits()
      .then((rows) => current && setOutfits(rows))
      .catch((e) => {
        console.error('No se pudieron abrir los outfits:', e);
        if (current) notify('No se pudieron abrir tus outfits. Revisa tu conexión.');
      });
    return () => {
      current = false;
    };
  }, [items, notify]);

  const byId = new Map(items.map((g) => [g.id, g] as const));
  // Una prenda eliminada del clóset deja de aparecer en los outfits.
  const visible = board.filter((p) => byId.has(p.id));
  const worn = items.filter((g) => visible.some((p) => p.id === g.id));

  async function apply(change: () => Promise<unknown>) {
    try {
      await change();
      setOutfits(await listOutfits());
      return true;
    } catch (e) {
      console.error('No se pudo guardar el outfit:', e);
      notify('No se pudo guardar el outfit. Intenta de nuevo.');
      return false;
    }
  }

  function clear() {
    setBoard([]);
    setName('');
    setCurrent(null);
    setSelected(null);
  }

  function add(id: string, at?: { x: number; y: number }) {
    const { categoria } = byId.get(id)!;
    const repeated = visible.filter((p) => byId.get(p.id)!.categoria === categoria).length;
    const piece = { ...placePiece(id, categoria, repeated), ...at };
    setBoard((b) => [...b, piece]);
    setSelected(piece.key);
  }

  function toPercent(clientX: number, clientY: number) {
    const r = canvas.current!.getBoundingClientRect();
    return {
      x: ((clientX - r.left) / r.width) * 100,
      y: ((clientY - r.top) / r.height) * 100,
    };
  }

  const change = (key: string, fn: (p: Piece) => Partial<Piece>) =>
    setBoard((b) => b.map((p) => (p.key === key ? { ...p, ...fn(p) } : p)));

  const resize = (key: string, by: number) =>
    change(key, (p) => ({ w: clamp(p.w + by, 14, 80) }));

  function remove(key: string) {
    setBoard((b) => b.filter((p) => p.key !== key));
    setSelected(null);
  }

  function toFront(key: string) {
    setBoard((b) => [...b.filter((p) => p.key !== key), ...b.filter((p) => p.key === key)]);
  }

  function onKey(e: React.KeyboardEvent, key: string) {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-2, 0],
      ArrowRight: [2, 0],
      ArrowUp: [0, -2],
      ArrowDown: [0, 2],
    };
    const move = moves[e.key];
    if (move) {
      change(key, (p) => ({
        x: clamp(p.x + move[0], 0, 100),
        y: clamp(p.y + move[1], 0, 100),
      }));
    } else if (e.key === 'Delete' || e.key === 'Backspace') remove(key);
    else if (e.key === '+') resize(key, 4);
    else if (e.key === '-') resize(key, -4);
    else return;
    e.preventDefault();
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const previous = outfits.find((o) => o.id === current);
    const outfit: Outfit = {
      id: previous?.id || crypto.randomUUID(),
      nombre: name.trim(),
      piezas: visible,
      created_at: previous?.created_at || new Date().toISOString(),
    };
    if (await apply(() => saveOutfit(outfit))) {
      setCurrent(outfit.id);
      notify(previous ? 'Outfit actualizado' : 'Outfit guardado');
    }
  }

  async function erase(outfit: Outfit) {
    if (!(await apply(() => removeOutfit(outfit.id)))) return;
    if (current === outfit.id) clear();
    notify(`Se eliminó "${outfit.nombre}"`, () => apply(() => saveOutfit(outfit)));
  }

  if (!items.length) {
    return (
      <section>
        <h1>Outfits</h1>
        <div className="empty">
          <p className="empty-title">Primero, las prendas</p>
          <p>Añade al menos una y vuelve para combinarla en el lienzo.</p>
          <button className="button solid" onClick={onAdd}>
            <Plus aria-hidden size={17} strokeWidth={1.5} /> Añadir prenda
          </button>
        </div>
      </section>
    );
  }

  return (
    <section>
      <div className="heading">
        <h1>Outfits</h1>
        {board.length > 0 && (
          <button className="button" onClick={clear}>
            Lienzo nuevo
          </button>
        )}
      </div>

      <div className="studio">
        <div className="rack" aria-label="Prendas para combinar">
          {items.map((g) => (
            <button
              key={g.id}
              className="rack-item"
              draggable
              onDragStart={(e) => e.dataTransfer.setData('text/plain', g.id)}
              onClick={() => add(g.id)}
              aria-label={`Poner ${g.nombre} en el lienzo`}
              title={g.nombre}
            >
              <Photo garment={g} alt="" />
            </button>
          ))}
        </div>

        <div className="canvas-column">
          <div
            ref={canvas}
            className="canvas"
            onPointerDown={(e) => e.target === e.currentTarget && setSelected(null)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const id = e.dataTransfer.getData('text/plain');
              if (byId.has(id)) add(id, toPercent(e.clientX, e.clientY));
            }}
          >
            {!visible.length && (
              <p className="canvas-empty">Toca o arrastra una prenda para empezar</p>
            )}
            {visible.map((p) => (
              <button
                key={p.key}
                className={`piece${selected === p.key ? ' selected' : ''}`}
                style={place(p)}
                aria-label={`${byId.get(p.id)!.nombre}. Flechas para mover, más y menos para el tamaño, suprimir para quitar`}
                onFocus={() => setSelected(p.key)}
                onKeyDown={(e) => onKey(e, p.key)}
                onPointerDown={(e) => {
                  const at = toPercent(e.clientX, e.clientY);
                  grab.current = { key: p.key, dx: p.x - at.x, dy: p.y - at.y };
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setSelected(p.key);
                }}
                onPointerMove={(e) => {
                  const g = grab.current;
                  if (g?.key !== p.key) return;
                  const at = toPercent(e.clientX, e.clientY);
                  change(p.key, () => ({
                    x: clamp(at.x + g.dx, 0, 100),
                    y: clamp(at.y + g.dy, 0, 100),
                  }));
                }}
                onPointerUp={() => (grab.current = null)}
                onPointerCancel={() => (grab.current = null)}
              >
                <PieceImage garment={byId.get(p.id)!} />
              </button>
            ))}
          </div>

          <div className="toolbar" role="toolbar" aria-label="Prenda seleccionada">
            {(
              [
                ['Más chica', Minus, (k: string) => resize(k, -6)],
                ['Más grande', Plus, (k: string) => resize(k, 6)],
                ['Traer al frente', ArrowUpToLine, toFront],
                ['Quitar del lienzo', Trash2, remove],
              ] as const
            ).map(([label, Icon, run]) => (
              <button
                key={label}
                className="icon-button"
                aria-label={label}
                title={label}
                disabled={!selected}
                onClick={() => selected && run(selected)}
              >
                <Icon size={18} strokeWidth={1.5} />
              </button>
            ))}
          </div>

          <form className="outfit-form" onSubmit={save}>
            <label className="field">
              Nombre del outfit
              <input
                required
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <button className="button solid" disabled={!visible.length}>
              {current ? 'Actualizar outfit' : 'Guardar outfit'}
            </button>
            <button
              type="button"
              className="button"
              disabled={!worn.length || worn.every(usedToday)}
              onClick={() => onWear(worn)}
            >
              {worn.length && worn.every(usedToday) ? 'Usado hoy' : 'Usar hoy'}
            </button>
          </form>
        </div>
      </div>

      {outfits.length > 0 && (
        <>
          <h2>Guardados</h2>
          <ul className="outfit-list">
            {outfits.map((o) => {
              const alive = o.piezas.filter((p) => byId.has(p.id));
              return (
                <li key={o.id}>
                  <button
                    className="outfit-open"
                    aria-label={`Abrir ${o.nombre}`}
                    aria-current={current === o.id || undefined}
                    onClick={() => {
                      setBoard(o.piezas);
                      setName(o.nombre);
                      setCurrent(o.id);
                      setSelected(null);
                      canvas.current?.scrollIntoView({ block: 'center' });
                    }}
                  >
                    <span className="canvas mini" aria-hidden>
                      {alive.map((p) => (
                        <span className="piece" key={p.key} style={place(p)}>
                          <PieceImage garment={byId.get(p.id)!} />
                        </span>
                      ))}
                    </span>
                  </button>
                  <div className="caption-row">
                    <div>
                      <p className="name">{o.nombre}</p>
                      <p className="muted">{countPieces(alive.length)}</p>
                    </div>
                    <button
                      className="icon-button"
                      aria-label={`Eliminar ${o.nombre}`}
                      onClick={() => erase(o)}
                    >
                      <Trash2 size={17} strokeWidth={1.5} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
