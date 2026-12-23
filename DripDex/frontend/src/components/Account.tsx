'use client';
import { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { VIEW_OPTIONS, View, displayName, explain } from '@/lib/account';
import {
  Garment,
  deletePhotos,
  exportCloset,
  listPhotos,
  passwordClient,
  pieces,
  restoreCloset,
  squareImage,
  supabase,
  uploadPhoto,
} from '@/lib/data';
import { AuthMode, CodeField, PasswordField } from './Auth';
import { Avatar, Notify } from './ui';

type Props = {
  user: User | null;
  items: Garment[];
  view: View;
  onView: (patch: Partial<View>) => void;
  onAuth: (m: AuthMode) => void;
  notify: Notify;
  onRestored: () => Promise<void>;
};

/** Formulario con su propio estado de espera y error. */
function Form({
  onSubmit,
  children,
}: {
  onSubmit: () => Promise<unknown>;
  children: (busy: boolean) => React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form
      className="account-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
          await onSubmit();
        } catch (e) {
          setError(explain(e));
        }
        setBusy(false);
      }}
    >
      {children(busy)}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function Segments<K extends 'tema' | 'tamano'>({
  legend,
  name,
  view,
  onView,
}: {
  legend: string;
  name: K;
  view: View;
  onView: Props['onView'];
}) {
  return (
    <fieldset className="field">
      <legend>{legend}</legend>
      <div className="segments">
        {Object.entries(VIEW_OPTIONS[name]).map(([id, label]) => (
          <label key={id}>
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={view[name] === id}
              onChange={() => onView({ [name]: id } as Partial<View>)}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ViewSettings({ view, onView }: Pick<Props, 'view' | 'onView'>) {
  return (
    <section className="account-section">
      <h2>Visualización</h2>
      <div className="account-form">
        <Segments legend="Tema" name="tema" view={view} onView={onView} />
        <Segments legend="Tamaño de las prendas" name="tamano" view={view} onView={onView} />
        <label className="field">
          Orden del clóset
          <select
            value={view.orden}
            onChange={(e) => onView({ orden: e.target.value as View['orden'] })}
          >
            {Object.entries(VIEW_OPTIONS.orden).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={view.portada}
            onChange={(e) => onView({ portada: e.target.checked })}
          />
          Mostrar en grande la prenda más reciente
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={view.precios}
            onChange={(e) => onView({ precios: e.target.checked })}
          />
          Mostrar precios en Estadísticas
        </label>
      </div>
    </section>
  );
}

async function checkPassword(email: string, password: string) {
  const { error } = await passwordClient().auth.signInWithPassword({ email, password });
  if (error) {
    throw error.code === 'invalid_credentials'
      ? Object.assign(new Error(), { code: 'wrong_password' })
      : error;
  }
}

function Profile({ user, notify }: { user: User; notify: Notify }) {
  const saved = (user.user_metadata.nombre as string) || '';
  const [name, setName] = useState(saved);
  const [photoError, setPhotoError] = useState('');
  const [uploading, setUploading] = useState(false);
  const avatar = user.user_metadata.avatar as string | undefined;

  async function setAvatar(file?: File) {
    setPhotoError('');
    setUploading(true);
    let path: string | null = null;
    try {
      if (file) {
        const image = await squareImage(file).catch(() => null);
        if (!image) throw new Error('usa una foto JPG, PNG o WebP');
        path = await uploadPhoto(supabase!, user.id, 'perfil', image);
      }
      const { error } = await supabase!.auth.updateUser({ data: { avatar: path } });
      if (error) {
        if (path) deletePhotos([path]);
        throw error;
      }
      if (avatar) deletePhotos([avatar]);
      notify(path ? 'Foto de perfil actualizada' : 'Foto de perfil eliminada');
    } catch (e) {
      setPhotoError(explain(e));
    }
    setUploading(false);
  }

  return (
    <section className="account-section">
      <h2>Perfil</h2>
      <div className="account-photo">
        <Avatar user={user} />
        <div>
          <div className="row">
            <label className={`button${uploading ? ' disabled' : ''}`}>
              {uploading ? 'Guardando…' : avatar ? 'Cambiar foto' : 'Elegir foto'}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                disabled={uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) setAvatar(file);
                }}
              />
            </label>
            {avatar && !uploading && (
              <button type="button" className="link" onClick={() => setAvatar()}>
                Quitar
              </button>
            )}
          </div>
          {photoError && (
            <p className="form-error" role="alert">
              {photoError}
            </p>
          )}
        </div>
      </div>
      <Form
        onSubmit={async () => {
          const { error } = await supabase!.auth.updateUser({ data: { nombre: name.trim() } });
          if (error) throw error;
          notify('Nombre actualizado');
        }}
      >
        {(busy) => (
          <>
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
            <button className="button" disabled={busy || !name.trim() || name.trim() === saved}>
              Guardar nombre
            </button>
          </>
        )}
      </Form>
    </section>
  );
}

function TwoStep({ user, notify }: { user: User; notify: Notify }) {
  const mfa = supabase!.auth.mfa;
  const active = user.factors?.find((f) => f.status === 'verified');
  const [setup, setSetup] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');

  if (active) {
    return (
      <Form
        onSubmit={async () => {
          // Pedir el código evita que alguien la apague en una pantalla abierta.
          const check = await mfa.challengeAndVerify({ factorId: active.id, code });
          if (check.error) throw check.error;
          const { error } = await mfa.unenroll({ factorId: active.id });
          if (error) throw error;
          await supabase!.auth.refreshSession();
          setCode('');
          notify('Verificación en dos pasos desactivada');
        }}
      >
        {(busy) => (
          <>
            <p>Activada. Al entrar se pide un código de tu aplicación.</p>
            <CodeField value={code} onChange={setCode} />
            <button className="button" disabled={busy}>
              Desactivar
            </button>
          </>
        )}
      </Form>
    );
  }

  if (!setup) {
    return (
      <Form
        onSubmit={async () => {
          // Un intento anterior sin terminar impediría empezar otro.
          const { data: old } = await mfa.listFactors();
          for (const f of old?.all || []) {
            if (f.status === 'unverified') await mfa.unenroll({ factorId: f.id });
          }
          const { data, error } = await mfa.enroll({ factorType: 'totp', issuer: 'DripDex' });
          if (error) throw error;
          setSetup({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
        }}
      >
        {(busy) => (
          <>
            <p className="note">
              Aunque alguien sepa tu contraseña, no podrá entrar sin el código de tu teléfono.
            </p>
            <button className="button" disabled={busy}>
              Activar
            </button>
          </>
        )}
      </Form>
    );
  }

  return (
    <Form
      onSubmit={async () => {
        const { error } = await mfa.challengeAndVerify({ factorId: setup.id, code });
        if (error) throw error;
        await supabase!.auth.signOut({ scope: 'others' });
        setSetup(null);
        setCode('');
        notify('Verificación en dos pasos activada');
      }}
    >
      {(busy) => (
        <>
          <p>
            Escanea el código con Google Authenticator, Authy o similar, y escribe el número que
            aparezca.
          </p>
          <img className="qr" src={setup.qr} alt="Código QR para tu aplicación" />
          <p className="note">
            ¿Estás en el teléfono? Copia esta clave en la aplicación y guárdala en un lugar seguro:{' '}
            <code>{setup.secret}</code>
          </p>
          <CodeField value={code} onChange={setCode} />
          <div className="row">
            <button className="button solid" disabled={busy}>
              Verificar
            </button>
            <button type="button" className="link" onClick={() => setSetup(null)}>
              Cancelar
            </button>
          </div>
        </>
      )}
    </Form>
  );
}

function Security({ user, notify }: { user: User; notify: Notify }) {
  const auth = supabase!.auth;
  const [email, setEmail] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [current, setCurrent] = useState('');
  const [fresh, setFresh] = useState('');
  const [emailSent, setEmailSent] = useState('');

  return (
    <section className="account-section">
      <h2>Acceso y seguridad</h2>
      <details>
        <summary>Cambiar correo</summary>
        <Form
          onSubmit={async () => {
            setEmailSent('');
            await checkPassword(user.email!, emailPassword);
            const { error } = await auth.updateUser(
              { email },
              { emailRedirectTo: window.location.origin }
            );
            if (error) throw error;
            setEmailPassword('');
            setEmailSent(
              `Abre los enlaces que enviamos a ${user.email} y a ${email} para terminar el cambio.`
            );
          }}
        >
          {(busy) => (
            <>
              <label className="field">
                Correo nuevo
                <input
                  required
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value.trim())}
                />
              </label>
              <PasswordField
                label="Tu contraseña"
                value={emailPassword}
                onChange={setEmailPassword}
              />
              <button className="button" disabled={busy}>
                Cambiar correo
              </button>
              {emailSent && <p role="status">{emailSent}</p>}
            </>
          )}
        </Form>
      </details>
      <details>
        <summary>Cambiar contraseña</summary>
        <Form
          onSubmit={async () => {
            await checkPassword(user.email!, current);
            const { error } = await auth.updateUser({ password: fresh });
            if (error) throw error;
            await auth.signOut({ scope: 'others' });
            setCurrent('');
            setFresh('');
            notify('Contraseña actualizada. Se cerró la sesión en los demás dispositivos.');
          }}
        >
          {(busy) => (
            <>
              <PasswordField label="Contraseña actual" value={current} onChange={setCurrent} />
              <PasswordField label="Contraseña nueva" value={fresh} onChange={setFresh} fresh />
              <button className="button" disabled={busy}>
                Cambiar contraseña
              </button>
            </>
          )}
        </Form>
      </details>
      <details>
        <summary>Verificación en dos pasos</summary>
        <TwoStep user={user} notify={notify} />
      </details>
      <details>
        <summary>Otros dispositivos</summary>
        <Form
          onSubmit={async () => {
            const { error } = await auth.signOut({ scope: 'others' });
            if (error) throw error;
            notify('Se cerró la sesión en los demás dispositivos');
          }}
        >
          {(busy) => (
            <>
              <p className="note">
                Úsalo si perdiste un teléfono o entraste en una computadora ajena. Si DripDex
                está abierto allá, puede tardar hasta una hora.
              </p>
              <button className="button" disabled={busy}>
                Cerrar las demás sesiones
              </button>
            </>
          )}
        </Form>
      </details>
    </section>
  );
}

function DeleteAccount({ user, notify }: { user: User; notify: Notify }) {
  const [password, setPassword] = useState('');
  return (
    <details>
      <summary>Eliminar mi cuenta</summary>
      <Form
        onSubmit={async () => {
          await checkPassword(user.email!, password);
          const photos = await listPhotos(user.id);
          const { error } = await supabase!.rpc('borrar_cuenta');
          if (error) throw error;
          await deletePhotos(photos);
          await supabase!.auth.signOut({ scope: 'local' });
          notify('Tu cuenta y tus prendas se eliminaron');
        }}
      >
        {(busy) => (
          <>
            <p>
              Se borran tu perfil, tus prendas, tus fotos y tus outfits en todos tus dispositivos.
              No se puede deshacer.
            </p>
            <PasswordField label="Tu contraseña" value={password} onChange={setPassword} />
            <button className="button danger" disabled={busy}>
              {busy ? 'Eliminando…' : 'Eliminar para siempre'}
            </button>
          </>
        )}
      </Form>
    </details>
  );
}

export default function Account({ user, items, view, onView, onAuth, notify, onRestored }: Props) {
  const [since, setSince] = useState('');
  const [restoring, setRestoring] = useState('');
  const [restoreError, setRestoreError] = useState('');

  async function restore(file: File) {
    setRestoreError('');
    setRestoring('Leyendo…');
    try {
      const count = await restoreCloset(file, items, (n, all) => setRestoring(`${n} de ${all}`));
      notify(count ? `Se recuperaron ${pieces(count)}` : 'Todo lo de esa copia ya está en tu clóset');
    } catch (e) {
      setRestoreError(explain(e));
    }
    // También tras un error: lo que alcanzó a guardarse debe verse.
    await onRestored();
    setRestoring('');
  }

  useEffect(() => {
    if (user) {
      setSince(
        new Date(user.created_at).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' })
      );
    }
  }, [user]);

  const data = (
    <section className="account-section">
      <h2>Tus datos</h2>
      <Form onSubmit={() => exportCloset(items)}>
        {(busy) => (
          <>
            <p className="note">Un archivo con tus prendas, fotos y outfits, para tener una copia.</p>
            <div className="row">
              <button className="button" disabled={busy || !items.length}>
                {busy ? 'Preparando…' : 'Descargar copia'}
              </button>
              <label className={`button${restoring ? ' disabled' : ''}`}>
                {restoring || 'Restaurar copia'}
                <input
                  type="file"
                  accept=".json,application/json"
                  className="sr-only"
                  disabled={!!restoring}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) restore(file);
                  }}
                />
              </label>
            </div>
            {restoreError && (
              <p className="form-error" role="alert">
                {restoreError}
              </p>
            )}
          </>
        )}
      </Form>
      {user && <DeleteAccount user={user} notify={notify} />}
    </section>
  );

  if (!user) {
    return (
      <section>
        <h1>Tu cuenta</h1>
        <p className="lede">
          Con una cuenta ves el mismo clóset en tu teléfono y en tu computadora.
        </p>
        {supabase ? (
          <div className="row account-start">
            <button className="button solid" onClick={() => onAuth('crear')}>
              Crear cuenta
            </button>
            <button className="button" onClick={() => onAuth('entrar')}>
              Entrar
            </button>
          </div>
        ) : (
          <p className="note">Las cuentas no están configuradas en este servidor.</p>
        )}
        <div className="account-sections">
          <ViewSettings view={view} onView={onView} />
          {data}
        </div>
      </section>
    );
  }

  return (
    <section>
      <div className="heading">
        <h1>{displayName(user)}</h1>
        <button
          className="button"
          onClick={async () => {
            const { error } = await supabase!.auth.signOut({ scope: 'local' });
            notify(error ? explain(error) : 'Sesión cerrada');
          }}
        >
          Cerrar sesión
        </button>
      </div>
      <p className="muted account-meta">
        {user.email}. {pieces(items.length)}.{since && ` En DripDex desde ${since}.`}
      </p>
      <div className="account-sections">
        <Profile key={user.id} user={user} notify={notify} />
        <ViewSettings view={view} onView={onView} />
        <Security user={user} notify={notify} />
        {data}
      </div>
    </section>
  );
}
