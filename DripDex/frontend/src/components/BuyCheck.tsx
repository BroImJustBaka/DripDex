'use client';
import { useEffect, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import {
  CATEGORIES,
  DUPLICATE,
  Garment,
  StoreResult,
  describeImage,
  duplicateScore,
  guessCategory,
  guessColor,
  matches,
  searchStores,
  shrink,
  wakeApi,
} from '@/lib/data';
import { SkeletonGrid, StoreCard, Thumb, useSlow } from './ui';

type Candidate = { nombre: string; categoria: string; color_hex: string };
type Props = { items: Garment[]; onOpen: (g: Garment) => void };

export default function BuyCheck({ items, onOpen }: Props) {
  const [query, setQuery] = useState('');
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [results, setResults] = useState<StoreResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [photoError, setPhotoError] = useState('');
  const slow = useSlow(searching || reading);

  useEffect(wakeApi, []);

  async function run(text: string, known?: Partial<Candidate>) {
    const nombre = text.trim();
    if (!nombre) return;
    setCandidate({
      nombre,
      categoria: known?.categoria || guessCategory(nombre),
      color_hex: known?.color_hex || guessColor(nombre),
    });
    setError('');
    setResults(null);
    setSearching(true);
    try {
      setResults(await searchStores(nombre));
    } catch (e) {
      setError(
        e instanceof Error && e.name !== 'AbortError' && !(e instanceof TypeError)
          ? e.message
          : 'El servidor no respondió. Revisa tu conexión e inténtalo de nuevo.'
      );
    } finally {
      setSearching(false);
    }
  }

  async function fromPhoto(file?: File) {
    if (!file) return;
    setPhotoError('');
    setReading(true);
    try {
      const d = await describeImage(await shrink(file));
      if (!d) {
        setPhotoError('La lectura de fotos está apagada. Describe la prenda con palabras.');
        return;
      }
      const text = d.query_busqueda || `${d.tipo} ${d.color_principal}`;
      setQuery(text);
      setReading(false);
      await run(text, {
        categoria: CATEGORIES[d.tipo] ? d.tipo : '',
        color_hex: /^#[a-f\d]{6}$/i.test(d.color_hex) ? d.color_hex : '',
      });
    } catch (e) {
      setPhotoError(
        e instanceof Error && /sesión/.test(e.message)
          ? 'Inicia sesión para buscar con una foto.'
          : 'No se pudo leer la foto. Describe la prenda con palabras.'
      );
    } finally {
      setReading(false);
    }
  }

  const similar = candidate?.categoria
    ? items
        .map((g) => ({ g, score: duplicateScore(g, candidate) }))
        .filter((x) => x.score >= DUPLICATE)
        .sort((a, b) => b.score - a.score)
        .map((x) => x.g)
    : [];
  const pairs =
    candidate?.categoria
      ? items.filter((g) =>
          matches(g, { ...candidate, color_hex: candidate.color_hex || '#888888' })
        )
      : [];

  const verdict = !candidate
    ? ''
    : !candidate.categoria
      ? 'Elige una categoría para compararla con tu clóset.'
      : similar.length
        ? similar.length === 1
          ? 'Ya tienes una muy parecida.'
          : `Ya tienes ${similar.length} muy parecidas.`
        : pairs.length
          ? `No tienes nada igual, y combina con ${pairs.length} de tus prendas.`
          : 'No tienes nada igual, pero tampoco con qué combinarla.';

  return (
    <section>
      <h1>¿Me lo compro?</h1>
      <p className="lede">Descríbela o sube una foto y compárala con lo que ya tienes.</p>

      <form
        className="buy-form"
        onSubmit={(e) => {
          e.preventDefault();
          run(query);
        }}
      >
        <label className="field">
          Prenda que te interesa
          <input
            required
            maxLength={200}
            placeholder="Playera negra oversize"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button className="button solid" disabled={searching || reading}>
          {searching ? 'Buscando…' : 'Buscar en tiendas'}
        </button>
        <label className={`button${reading || searching ? ' disabled' : ''}`}>
          <ImagePlus aria-hidden size={17} strokeWidth={1.5} />
          {reading ? 'Leyendo foto…' : 'Usar foto'}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            disabled={reading || searching}
            onChange={(e) => {
              fromPhoto(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </form>
      <p className="hint" role="status">
        {photoError}
        {slow && 'El servidor está despertando. Puede tardar hasta un minuto.'}
      </p>

      {candidate && (
        <>
          {items.length > 0 && (
            <div className="verdict">
              <p className="statement">{verdict}</p>
              <label className="field">
                Categoría
                <select
                  value={candidate.categoria}
                  onChange={(e) => setCandidate({ ...candidate, categoria: e.target.value })}
                >
                  <option value="">Sin definir</option>
                  {Object.entries(CATEGORIES).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {similar.length > 0 && (
            <>
              <h2>Parecidas en tu clóset</h2>
              <div className="strip">
                {similar.map((g) => (
                  <Thumb key={g.id} garment={g} onClick={() => onOpen(g)} />
                ))}
              </div>
            </>
          )}
          {pairs.length > 0 && (
            <>
              <h2>Combina con</h2>
              <div className="strip">
                {pairs.map((g) => (
                  <Thumb key={g.id} garment={g} onClick={() => onOpen(g)} />
                ))}
              </div>
            </>
          )}

          <h2>En tiendas</h2>
          <div aria-busy={searching}>
            {searching && <SkeletonGrid count={10} />}
            {error && (
              <div className="empty" role="alert">
                <p className="empty-title">No se pudo buscar</p>
                <p className="error-detail">{error}</p>
                <button className="button" onClick={() => run(candidate.nombre, candidate)}>
                  Reintentar
                </button>
              </div>
            )}
            {results?.length === 0 && (
              <div className="empty">
                <p className="empty-title">Sin resultados</p>
                <p>Prueba con menos palabras: tipo de prenda y color suelen bastar.</p>
              </div>
            )}
            {!!results?.length && (
              <div className="grid">
                {results.map((r) => (
                  <StoreCard key={r.url} item={r} />
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
