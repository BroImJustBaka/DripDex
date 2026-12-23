'use client';
import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, X } from 'lucide-react';
import { explain } from '@/lib/account';
import { supabase } from '@/lib/data';
import { Notify } from './ui';

export type AuthMode = 'entrar' | 'crear' | 'olvide' | 'codigo' | 'nueva';
export const MIN_PASSWORD = 10;

const TITLES: Record<AuthMode, string> = {
  entrar: 'Entrar',
  crear: 'Crear cuenta',
  olvide: 'Recuperar acceso',
  codigo: 'Verificación en dos pasos',
  nueva: 'Contraseña nueva',
};

export function PasswordField({
  label,
  value,
  onChange,
  fresh,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** Contraseña que se está creando, no la que ya existe. */
  fresh?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="field">
      <label>
        {label}
        <span className="password">
          <input
            required
            type={visible ? 'text' : 'password'}
            autoComplete={fresh ? 'new-password' : 'current-password'}
            minLength={fresh ? MIN_PASSWORD : undefined}
            maxLength={72}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
          <button
            type="button"
            className="icon-button"
            aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
            onClick={() => setVisible(!visible)}
          >
            {visible ? <EyeOff size={18} strokeWidth={1.5} /> : <Eye size={18} strokeWidth={1.5} />}
          </button>
        </span>
      </label>
      {fresh && <span className="hint">Mínimo {MIN_PASSWORD} caracteres.</span>}
    </div>
  );
}

export function CodeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      Código de 6 dígitos
      <input
        required
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d{6}"
        maxLength={6}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
      />
    </label>
  );
}

export default function Auth({
  mode,
  setMode,
  onClose,
  onCode,
  notify,
}: {
  mode: AuthMode;
  setMode: (m: AuthMode) => void;
  onClose: () => void;
  /** El código fue correcto; si venía de recuperar el acceso, sigue la contraseña nueva. */
  onCode: () => void;
  notify: Notify;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');

  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    setError('');
    setSent('');
    setPassword('');
    setCode('');
  }, [mode]);

  const auth = supabase!.auth;
  const redirect = typeof window === 'undefined' ? '' : window.location.origin;

  async function run() {
    if (mode === 'entrar') {
      const { error } = await auth.signInWithPassword({ email, password });
      if (error) throw error;
    } else if (mode === 'crear') {
      const { data, error } = await auth.signUp({
        email,
        password,
        options: { emailRedirectTo: redirect, data: { nombre: name.trim() } },
      });
      if (error) throw error;
      if (!data.session) {
        setSent(`Te enviamos un enlace a ${email}. Ábrelo para activar tu cuenta.`);
        return;
      }
    } else if (mode === 'olvide') {
      const { error } = await auth.resetPasswordForEmail(email, { redirectTo: redirect });
      if (error) throw error;
      setSent(`Si ${email} tiene cuenta, recibirá un enlace para crear una contraseña nueva.`);
      return;
    } else if (mode === 'codigo') {
      const { data, error } = await auth.mfa.listFactors();
      if (error) throw error;
      const factor = data.totp[0];
      if (!factor) throw new Error('la cuenta no tiene verificación en dos pasos');
      const result = await auth.mfa.challengeAndVerify({ factorId: factor.id, code });
      if (result.error) throw result.error;
      onCode();
      return;
    } else {
      const { error } = await auth.updateUser({ password });
      if (error) throw error;
      // Quien tuviera la contraseña anterior deja de tener acceso.
      await auth.signOut({ scope: 'others' });
      notify('Contraseña actualizada');
    }
    onClose();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await run();
    } catch (e) {
      setError(explain(e));
      setCode('');
    }
    setBusy(false);
  }

  async function resend() {
    const { error } = await auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: redirect },
    });
    if (error) setError(explain(error));
    else setSent(`Enviamos otro enlace a ${email}.`);
  }

  async function dismiss() {
    // Sin el código no hay acceso: se cierra la sesión que quedó a medias.
    if (mode === 'codigo') await auth.signOut({ scope: 'local' });
    onClose();
  }

  const askEmail = mode === 'entrar' || mode === 'crear' || mode === 'olvide';

  return (
    <dialog
      ref={dialog}
      className="sheet narrow"
      aria-labelledby="auth-title"
      onClose={dismiss}
      onMouseDown={(e) => e.target === e.currentTarget && dialog.current?.close()}
    >
      <div className="sheet-body">
        <header className="sheet-head">
          <h2 id="auth-title">{TITLES[mode]}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Cerrar"
            onClick={() => dialog.current?.close()}
          >
            <X size={20} strokeWidth={1.5} />
          </button>
        </header>

        <form className="auth-form" onSubmit={submit}>
          {sent ? (
            <>
              <p role="status">{sent}</p>
              <p className="note">Si no aparece en unos minutos, revisa el correo no deseado.</p>
              {mode === 'crear' && (
                <button type="button" className="button" onClick={resend}>
                  Enviar otra vez
                </button>
              )}
            </>
          ) : (
            <>
              {mode === 'codigo' && (
                <p className="note">El código está en tu aplicación de autenticación.</p>
              )}
              {mode === 'crear' && (
                <label className="field">
                  Nombre
                  <input
                    required
                    autoComplete="name"
                    maxLength={60}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
              )}
              {askEmail && (
                <label className="field">
                  Correo
                  <input
                    required
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value.trim())}
                  />
                </label>
              )}
              {mode !== 'olvide' && mode !== 'codigo' && (
                <PasswordField
                  label="Contraseña"
                  value={password}
                  onChange={setPassword}
                  fresh={mode !== 'entrar'}
                />
              )}
              {mode === 'codigo' && <CodeField value={code} onChange={setCode} />}
              <button className="button solid" disabled={busy}>
                {busy
                  ? 'Un momento…'
                  : mode === 'olvide'
                    ? 'Enviar enlace'
                    : mode === 'codigo'
                      ? 'Verificar'
                      : mode === 'nueva'
                        ? 'Guardar contraseña'
                        : TITLES[mode]}
              </button>
            </>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {askEmail && (
            <div className="auth-links">
              {mode !== 'entrar' && (
                <button type="button" className="link" onClick={() => setMode('entrar')}>
                  Ya tengo cuenta
                </button>
              )}
              {mode === 'entrar' && (
                <>
                  <button type="button" className="link" onClick={() => setMode('crear')}>
                    Crear cuenta
                  </button>
                  <button type="button" className="link" onClick={() => setMode('olvide')}>
                    Olvidé mi contraseña
                  </button>
                </>
              )}
            </div>
          )}
        </form>
      </div>
    </dialog>
  );
}
