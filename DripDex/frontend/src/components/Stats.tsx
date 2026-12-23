'use client';
import { Garment, costPerUse, isForgotten, money, pieces, uses } from '@/lib/data';
import { Photo, Thumb } from './ui';

type Props = {
  items: Garment[];
  prices: boolean;
  onOpen: (g: Garment) => void;
  onFilter: (estado: string) => void;
  onAdd: () => void;
};

export default function Stats({ items, prices, onOpen, onFilter, onAdd }: Props) {
  if (!items.length) {
    return (
      <section>
        <h1>Estadísticas</h1>
        <div className="empty">
          <p className="empty-title">Todavía no hay nada que contar</p>
          <p>Con tu primera prenda verás su valor, sus usos y lo que te cuesta cada puesta.</p>
          <button className="button solid" onClick={onAdd}>
            Añadir prenda
          </button>
        </div>
      </section>
    );
  }

  const value = items.reduce((sum, g) => sum + Number(g.precio || 0), 0);
  const top = items
    .filter((g) => g.veces_usada > 0)
    .sort((a, b) => b.veces_usada - a.veces_usada)[0];
  const best = items
    .filter((g) => g.precio > 0 && g.veces_usada > 0)
    .sort((a, b) => costPerUse(a) - costPerUse(b))
    .slice(0, 5);
  const forgotten = items.filter(isForgotten);
  const count = (estado: string) => items.filter((g) => g.estado === estado).length;

  return (
    <section>
      <h1>Estadísticas</h1>
      <p className="statement">
        Tienes {pieces(items.length)}{prices && ` con un valor de ${money(value)}`}.
      </p>

      <div className="ledger">
        <div className="ledger-top">
          <h2>La más usada</h2>
          {top ? (
            <button className="feature" onClick={() => onOpen(top)}>
              <Photo garment={top} alt="" />
              <span className="feature-name">{top.nombre}</span>
              <span className="muted">{uses(top.veces_usada)}</span>
            </button>
          ) : (
            <p className="note">Marca “Me la puse hoy” en una prenda y aparecerá aquí.</p>
          )}
        </div>

        <div className="ledger-side">
          <h2>Mejor costo por uso</h2>
          {!prices ? (
            <p className="note">Los precios están ocultos. Puedes mostrarlos desde Tu cuenta.</p>
          ) : best.length ? (
            <ol className="ranking">
              {best.map((g) => (
                <li key={g.id}>
                  <button onClick={() => onOpen(g)}>
                    <Photo garment={g} alt="" />
                    <span className="ranking-name">
                      {g.nombre}
                      <span className="muted">
                        {money(g.precio)} en {uses(g.veces_usada)}
                      </span>
                    </span>
                    <span className="figure">{money(costPerUse(g))}</span>
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="note">Aparece cuando una prenda tiene precio y al menos un uso.</p>
          )}

          <h2>Fuera del clóset</h2>
          <div className="away">
            <button onClick={() => onFilter('en_lavadora')} disabled={!count('en_lavadora')}>
              <span className="figure">{count('en_lavadora')}</span> en lavadora
            </button>
            <button onClick={() => onFilter('prestada')} disabled={!count('prestada')}>
              <span className="figure">{count('prestada')}</span>{' '}
              {count('prestada') === 1 ? 'prestada' : 'prestadas'}
            </button>
          </div>
        </div>
      </div>

      <h2>Olvidadas</h2>
      {forgotten.length ? (
        <>
          <p className="note">
            {pieces(forgotten.length)} sin usar en más de 60 días.
          </p>
          <div className="strip">
            {forgotten.map((g) => (
              <Thumb
                key={g.id}
                garment={g}
                note={uses(g.veces_usada)}
                onClick={() => onOpen(g)}
              />
            ))}
          </div>
        </>
      ) : (
        <p className="note">Ninguna. Todo lo que tienes se ha movido en los últimos 60 días.</p>
      )}
    </section>
  );
}
