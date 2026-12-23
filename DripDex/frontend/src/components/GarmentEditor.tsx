'use client';
import { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, Trash2, X } from 'lucide-react';
import {
  CATEGORIES,
  DUPLICATE,
  Garment,
  STATES,
  describeImage,
  duplicateScore,
  optimizeImage,
  processPhoto,
  shrink,
  wakeApi,
} from '@/lib/data';
import { Photo, useSlow } from './ui';

type Props = {
  initial: Garment;
  items: Garment[];
  onSave: (g: Garment) => Promise<boolean>;
  onDelete: (g: Garment) => void;
  onClose: () => void;
};

export default function GarmentEditor({ initial, items, onSave, onDelete, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const photoRun = useRef(0);
  const [draft, setDraft] = useState(initial);
  const [price, setPrice] = useState(initial.precio ? String(initial.precio) : '');
  const [tags, setTags] = useState(initial.tags.join(', '));
  const [cutting, setCutting] = useState(false);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hint, setHint] = useState('');
  const [similar, setSimilar] = useState<Garment[]>([]);
  const slow = useSlow(cutting || reading, 8000);
  const exists = items.some((x) => x.id === initial.id);

  useEffect(() => {
    dialog.current?.showModal();
    wakeApi();
    return () => {
      photoRun.current = -1;
    };
  }, []);

  const set = (patch: Partial<Garment>) => {
    setSimilar([]);
    setDraft((d) => ({ ...d, ...patch }));
  };

  async function pickPhoto(file?: File) {
    if (!file) return;
    const run = ++photoRun.current;
    const current = () => photoRun.current === run;
    setHint('');
    setCutting(true);
    setReading(true);
    let photo: Blob;
    try {
      photo = await shrink(file);
      const preview = await optimizeImage(photo);
      if (!current()) return;
      set({ imagen_url: preview, imagen_origen: 'galeria' });
    } catch {
      if (!current()) return;
      setCutting(false);
      setReading(false);
      setHint('No pudimos abrir esa imagen. Prueba con una foto JPG, PNG o WebP.');
      return;
    }

    processPhoto(photo)
      .then((result) => current() && set(result))
      .catch(() => current() && setHint('No se pudo mejorar la foto; se usará la original.'))
      .finally(() => current() && setCutting(false));

    describeImage(photo)
      .then((d) => {
        if (!current()) return;
        if (!d) {
          setHint('La lectura automática está apagada. Completa los datos a mano.');
          return;
        }
        // Solo llena lo que sigue vacío: lo que escribiste no se toca.
        setDraft((g) => ({
          ...g,
          nombre: g.nombre || [CATEGORIES[d.tipo], d.color_principal].filter(Boolean).join(' '),
          categoria: g.categoria === 'otro' && CATEGORIES[d.tipo] ? d.tipo : g.categoria,
          color_nombre: g.color_nombre || d.color_principal,
          color_hex:
            !g.color_nombre && /^#[a-f\d]{6}$/i.test(d.color_hex) ? d.color_hex : g.color_hex,
          temporada: g.temporada.length || !d.temporada ? g.temporada : [d.temporada],
        }));
        setTags(
          (t) => t || [d.estilo, d.estampado_o_detalle].filter(Boolean).join(', ').toLowerCase()
        );
        setHint('Datos completados desde la foto. Revísalos antes de guardar.');
      })
      .catch(
        (e) =>
          current() &&
          setHint(
            /sesión/.test(e?.message)
              ? 'Inicia sesión para que los datos se completen desde la foto.'
              : 'No se pudo leer la foto. Completa los datos a mano.'
          )
      )
      .finally(() => current() && setReading(false));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const garment: Garment = {
      ...draft,
      nombre: draft.nombre.trim(),
      precio: Math.max(0, Number(price) || 0),
      prestada_a: draft.estado === 'prestada' ? draft.prestada_a?.trim() || null : null,
      tags: tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    };
    if (!exists && !similar.length) {
      const found = items.filter((x) => duplicateScore(x, garment) >= DUPLICATE);
      if (found.length) return setSimilar(found.slice(0, 3));
    }
    setSaving(true);
    if (!(await onSave(garment))) setSaving(false);
  }

  const status =
    cutting && reading
      ? 'Quitando el fondo y leyendo la prenda'
      : cutting
        ? 'Quitando el fondo'
        : reading
          ? 'Leyendo la prenda'
          : '';

  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-labelledby="editor-title"
      onClose={onClose}
      onMouseDown={(e) => e.target === e.currentTarget && dialog.current?.close()}
    >
      <form className="sheet-body" onSubmit={submit}>
        <header className="sheet-head">
          <h2 id="editor-title">{exists ? 'Editar prenda' : 'Nueva prenda'}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Cerrar sin guardar"
            onClick={() => dialog.current?.close()}
          >
            <X size={20} strokeWidth={1.5} />
          </button>
        </header>

        <div className="sheet-columns">
          <div className="photo-field">
            <div className={`photo-stage${cutting ? ' working' : ''}`}>
              <Photo garment={draft} alt={draft.imagen_url ? 'Foto de la prenda' : ''} />
            </div>
            <div className="row">
              <label className="button">
                <ImagePlus aria-hidden size={17} strokeWidth={1.5} />
                {draft.imagen_url ? 'Cambiar foto' : 'Elegir foto'}
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    pickPhoto(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
              <label className="button touch-only">
                <Camera aria-hidden size={17} strokeWidth={1.5} />
                Cámara
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  onChange={(e) => {
                    pickPhoto(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
              {draft.imagen_url && (
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    photoRun.current++;
                    setCutting(false);
                    setReading(false);
                    set({ imagen_url: '', imagen_origen: 'galeria' });
                  }}
                >
                  Quitar
                </button>
              )}
            </div>
            <p className="hint" role="status">
              {status ? `${status}…` : hint}
              {status && slow && ' La primera vez puede tardar un minuto. Ya puedes guardar así.'}
            </p>
          </div>

          <div className="fields">
            <label className="field wide">
              Nombre
              <input
                required
                maxLength={80}
                value={draft.nombre}
                onChange={(e) => set({ nombre: e.target.value })}
              />
            </label>
            <label className="field">
              Categoría
              <select
                value={draft.categoria}
                onChange={(e) => set({ categoria: e.target.value })}
              >
                {Object.entries(CATEGORIES).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Precio en pesos
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </label>
            <div className="field wide">
              <label htmlFor="color-name">Color</label>
              <div className="color-field">
                <input
                  type="color"
                  aria-label="Tono del color"
                  value={draft.color_hex}
                  onChange={(e) => set({ color_hex: e.target.value })}
                />
                <input
                  id="color-name"
                  value={draft.color_nombre}
                  onChange={(e) => set({ color_nombre: e.target.value })}
                />
              </div>
            </div>
            <fieldset className="field wide">
              <legend>Estado</legend>
              <div className="segments">
                {Object.entries(STATES).map(([id, label]) => (
                  <label key={id}>
                    <input
                      type="radio"
                      name="estado"
                      className="sr-only"
                      checked={draft.estado === id}
                      onChange={() => set({ estado: id })}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            {draft.estado === 'prestada' && (
              <label className="field wide">
                ¿A quién se la prestaste?
                <input
                  value={draft.prestada_a || ''}
                  onChange={(e) => set({ prestada_a: e.target.value })}
                />
              </label>
            )}
            <label className="field wide">
              Etiquetas, separadas por comas
              <input value={tags} onChange={(e) => setTags(e.target.value)} />
            </label>
            <label className="field wide">
              Notas
              <textarea
                rows={3}
                value={draft.notas || ''}
                onChange={(e) => set({ notas: e.target.value })}
              />
            </label>
          </div>
        </div>

        <footer className="sheet-foot">
          {similar.length > 0 && (
            <div className="similar" role="alert">
              <div className="similar-photos">
                {similar.map((g) => (
                  <Photo key={g.id} garment={g} />
                ))}
              </div>
              <p>
                Ya tienes algo muy parecido: {similar.map((g) => g.nombre).join(', ')}.
              </p>
            </div>
          )}
          {exists && (
            <button type="button" className="button danger" onClick={() => onDelete(initial)}>
              <Trash2 aria-hidden size={17} strokeWidth={1.5} />
              Eliminar
            </button>
          )}
          <button className="button solid" disabled={saving}>
            {saving
              ? 'Guardando…'
              : similar.length
                ? 'Guardar de todos modos'
                : 'Guardar prenda'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
