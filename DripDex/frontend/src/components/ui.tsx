'use client';
import { useEffect, useState } from 'react';
import { Shirt } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { displayName } from '@/lib/account';
import { CUTOUT, Garment, STATES, StoreResult, proxied, resolvePhotos } from '@/lib/data';

export type Notify = (text: string, undo?: () => void) => void;

export function Photo({ garment, alt }: { garment: Garment; alt?: string }) {
  const { imagen_url, imagen_origen, nombre } = garment;
  return (
    <span className={`photo${imagen_url && imagen_origen !== CUTOUT ? ' opaque' : ''}`}>
      {imagen_url ? (
        <img src={imagen_url} alt={alt ?? nombre} loading="lazy" decoding="async" />
      ) : (
        <Shirt aria-hidden size={30} strokeWidth={1.25} />
      )}
    </span>
  );
}

/** Foto de perfil, o la inicial mientras no haya una. */
export function Avatar({ user }: { user: User }) {
  const path = user.user_metadata.avatar as string | undefined;
  const [src, setSrc] = useState('');
  useEffect(() => {
    let current = true;
    setSrc('');
    if (path) resolvePhotos([path]).then((m) => current && setSrc(m.get(path) || ''));
    return () => {
      current = false;
    };
  }, [path]);
  return (
    <span className="avatar" aria-hidden>
      {src ? <img src={src} alt="" /> : displayName(user)[0].toUpperCase()}
    </span>
  );
}

export function StateBadge({ garment }: { garment: Garment }) {
  const { estado, prestada_a } = garment;
  return (
    <span className={`badge ${estado}`}>
      {estado === 'prestada' && prestada_a ? `Prestada a ${prestada_a}` : STATES[estado]}
    </span>
  );
}

export function Thumb({
  garment,
  note,
  onClick,
}: {
  garment: Garment;
  note?: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="thumb" onClick={onClick}>
      <Photo garment={garment} alt="" />
      <span className="thumb-name">{garment.nombre}</span>
      {note && <span className="muted">{note}</span>}
    </button>
  );
}

/** Intenta la imagen directa, luego por /image-proxy, y al final deja el nombre de la tienda. */
export function StoreCard({ item }: { item: StoreResult }) {
  const sources = item.image ? [item.image, proxied(item.image)] : [];
  const [attempt, setAttempt] = useState(0);
  const src = sources[attempt];
  return (
    <a className="store-card" href={item.url} target="_blank" rel="noreferrer">
      <span className="photo">
        {src ? (
          <img
            key={src}
            src={src}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setAttempt((n) => n + 1)}
          />
        ) : (
          <span className="store-fallback">{item.store}</span>
        )}
      </span>
      <span className="caption">
        <span className="store-title">{item.title}</span>
        <span className="muted">{item.store}</span>
      </span>
    </a>
  );
}

export function SkeletonGrid({ count = 8 }: { count?: number }) {
  return (
    <div className="grid" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div className="skeleton-card" key={i}>
          <div className="skeleton photo" />
          <div className="skeleton line" />
          <div className="skeleton line short" />
        </div>
      ))}
    </div>
  );
}

/** true cuando la espera ya es larga: casi siempre Render despertando. */
export function useSlow(active: boolean, ms = 5000) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!active) return;
    const timer = setTimeout(() => setSlow(true), ms);
    return () => clearTimeout(timer);
  }, [active, ms]);
  return slow;
}
