import { useCallback, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { SESSION_KEY, clearCache, linkParams, setOwner, supabase } from './data';

/* ---------- Sesión ---------- */

function storedSession(): Session | null {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
  } catch {
    return null;
  }
}

/** La cuenta tiene verificación en dos pasos y esta sesión aún no escribió el código. */
function needsCode(session: Session) {
  if (!session.user.factors?.some((f) => f.status === 'verified')) return false;
  try {
    const body = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(body)).aal !== 'aal2';
  } catch {
    return true;
  }
}

export function useAccount() {
  const [state, setState] = useState<{ ready: boolean; user: User | null; code: boolean }>({
    ready: false,
    user: null,
    code: false,
  });
  const [recovery, setRecovery] = useState(false);

  useEffect(() => {
    const take = (session: Session | null) => {
      const code = !!session && needsCode(session);
      const user = session && !code ? session.user : null;
      setOwner(user?.id ?? null);
      setState({ ready: true, user, code });
    };
    if (!supabase) return take(null);
    // La sesión guardada abre el clóset de inmediato, también sin conexión.
    const saved = storedSession();
    if (saved?.user) take(saved);
    if (linkParams.get('type') === 'recovery') setRecovery(true);
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') clearCache();
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      take(session ?? (event === 'INITIAL_SESSION' ? storedSession() : null));
    });

    // El nombre, la foto y las preferencias viajan en la sesión. Renovarla al abrir trae los
    // cambios de otro dispositivo, y la cierra aquí si se cerró desde allá.
    const auth = supabase.auth;
    let last = 0;
    const renew = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      if (!storedSession() || Date.now() - last < 60000) return;
      last = Date.now();
      auth.refreshSession().catch(() => {});
    };
    renew();
    document.addEventListener('visibilitychange', renew);
    return () => {
      data.subscription.unsubscribe();
      document.removeEventListener('visibilitychange', renew);
    };
  }, []);

  return { ...state, recovery: recovery && (!!state.user || state.code), setRecovery };
}

export const displayName = (user: User) =>
  (user.user_metadata.nombre as string | undefined)?.trim() || user.email!.split('@')[0];

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'El correo o la contraseña no coinciden.',
  wrong_password: 'La contraseña no es correcta.',
  email_not_confirmed: 'Falta confirmar tu correo. Abre el enlace que te enviamos.',
  email_address_invalid: 'Ese correo no parece válido.',
  email_address_not_authorized: 'El servidor de correo todavía no puede escribir a esa dirección.',
  email_exists: 'Ese correo ya está en uso.',
  user_already_exists: 'Ese correo ya tiene cuenta. Entra con tu contraseña.',
  weak_password: 'Esa contraseña es fácil de adivinar. Prueba con una más larga.',
  same_password: 'La contraseña nueva es igual a la actual.',
  over_email_send_rate_limit: 'Ya se enviaron varios correos. Espera una hora e intenta de nuevo.',
  over_request_rate_limit: 'Demasiados intentos. Espera unos minutos.',
  mfa_verification_failed: 'El código no coincide. Usa el que se ve ahora en tu aplicación.',
  mfa_challenge_expired: 'El código venció. Escribe el nuevo.',
  signup_disabled: 'El registro está cerrado por ahora.',
  reauthentication_needed: 'Por seguridad, sal, vuelve a entrar e intenta de nuevo.',
};

export function explain(e: unknown): string {
  const { code, name, message } = (e || {}) as { code?: string; name?: string; message?: string };
  if (code && MESSAGES[code]) return MESSAGES[code];
  if (message === 'confirma_contrasena') return 'Pasó mucho tiempo. Escribe tu contraseña otra vez.';
  console.error('Cuenta:', e);
  if (name === 'AuthRetryableFetchError' || /fetch/i.test(message || '')) {
    return 'No hay conexión con el servidor. Intenta de nuevo.';
  }
  return `No se pudo completar: ${message || 'error desconocido'}`;
}

/** Mensaje para quien llega desde un enlace del correo. */
export function linkNotice(): string {
  if (linkParams.get('error_code')) {
    return 'El enlace venció o ya se usó. Pide uno nuevo.';
  }
  if (linkParams.get('type') === 'signup') return 'Correo confirmado. Ya estás dentro.';
  if (linkParams.get('type') === 'email_change') return 'Tu correo quedó actualizado.';
  return linkParams.get('message') ? 'Falta confirmar desde el otro correo.' : '';
}

/* ---------- Visualización ---------- */

export const VIEW_OPTIONS = {
  tema: { sistema: 'Automático', claro: 'Claro', oscuro: 'Oscuro' },
  tamano: { amplia: 'Grande', normal: 'Mediano', compacta: 'Chico' },
  orden: {
    recientes: 'Más recientes',
    nombre: 'Nombre',
    mas_usadas: 'Más usadas',
    menos_usadas: 'Menos usadas',
    precio: 'Precio, de mayor a menor',
  },
} as const;

export type View = {
  tema: keyof typeof VIEW_OPTIONS.tema;
  tamano: keyof typeof VIEW_OPTIONS.tamano;
  orden: keyof typeof VIEW_OPTIONS.orden;
  portada: boolean;
  precios: boolean;
};

const DEFAULT_VIEW: View = {
  tema: 'sistema',
  tamano: 'normal',
  orden: 'recientes',
  portada: true,
  precios: true,
};
const VIEW_KEY = 'dripdex-vista';

/** Descarta valores que esta versión no conoce. */
function cleanView(raw: unknown): View {
  const v = { ...DEFAULT_VIEW, ...(raw && typeof raw === 'object' ? raw : {}) } as View;
  for (const k of ['tema', 'tamano', 'orden'] as const) {
    if (!Object.hasOwn(VIEW_OPTIONS[k], v[k])) Object.assign(v, { [k]: DEFAULT_VIEW[k] });
  }
  return v;
}

function store(view: View) {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(view));
  } catch {
    // Sin almacenamiento, la preferencia dura lo que dure la pestaña.
  }
}

/** Preferencias de pantalla: en este navegador siempre, y en la cuenta si hay sesión. */
export function useView(user: User | null) {
  const [view, setView] = useState(DEFAULT_VIEW);
  const remote = user?.user_metadata.vista ? JSON.stringify(user.user_metadata.vista) : '';

  useEffect(() => {
    try {
      const next = cleanView(JSON.parse(remote || localStorage.getItem(VIEW_KEY) || 'null'));
      if (remote) store(next);
      setView(next);
    } catch {
      setView(DEFAULT_VIEW);
    }
  }, [remote]);

  useEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const paint = () => {
      const on = view.tema === 'oscuro' || (view.tema === 'sistema' && dark.matches);
      document.documentElement.dataset.theme = on ? 'dark' : 'light';
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', on ? '#171715' : '#F7F6F2');
    };
    // La primera pintura la hace el script de layout.tsx con lo guardado.
    if (view !== DEFAULT_VIEW) paint();
    dark.addEventListener('change', paint);
    return () => dark.removeEventListener('change', paint);
  }, [view]);

  const change = useCallback(
    (patch: Partial<View>) => {
      const next = { ...view, ...patch };
      setView(next);
      store(next);
      if (user) {
        supabase!.auth
          .updateUser({ data: { vista: next } })
          .then(({ error }) => error && console.warn('Vista sin sincronizar:', error));
      }
    },
    [view, user]
  );
  return [view, change] as const;
}
