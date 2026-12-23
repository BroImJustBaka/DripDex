-- DripDex: cuentas. Ejecútalo una vez en SQL Editor, después de schema.sql.
-- Se puede repetir sin riesgo: no borra ni modifica prendas ni outfits.
-- Contraseñas (hash bcrypt), sesiones y JWT los maneja Supabase Auth.

begin;

-- 1. Safari no genera WebP desde el navegador: se aceptan también PNG y JPEG.
update storage.buckets
set allowed_mime_types = array['image/webp', 'image/png', 'image/jpeg']
where id = 'prendas-images';

-- 2. Sin sesión no hay acceso a ninguna tabla, ni siquiera a una lista vacía.
revoke all on public.prendas, public.outfits, public.outfit_prendas, public.historial_usos from anon;

-- 3. Verificación en dos pasos exigida por la base de datos, no solo por la pantalla:
--    quien la activó no puede leer nada con una sesión que solo pasó la contraseña.
create schema if not exists privado;
grant usage on schema privado to authenticated;

create or replace function privado.sesion_completa() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    or not exists (
      select 1 from auth.mfa_factors
      where user_id = auth.uid() and status = 'verified'
    );
$$;
revoke all on function privado.sesion_completa() from public;
grant execute on function privado.sesion_completa() to authenticated;

drop policy if exists "sesion completa" on public.prendas;
create policy "sesion completa" on public.prendas as restrictive for all to authenticated
  using ((select privado.sesion_completa())) with check ((select privado.sesion_completa()));
drop policy if exists "sesion completa" on public.outfits;
create policy "sesion completa" on public.outfits as restrictive for all to authenticated
  using ((select privado.sesion_completa())) with check ((select privado.sesion_completa()));
drop policy if exists "sesion completa" on public.outfit_prendas;
create policy "sesion completa" on public.outfit_prendas as restrictive for all to authenticated
  using ((select privado.sesion_completa())) with check ((select privado.sesion_completa()));
drop policy if exists "sesion completa" on public.historial_usos;
create policy "sesion completa" on public.historial_usos as restrictive for all to authenticated
  using ((select privado.sesion_completa())) with check ((select privado.sesion_completa()));
drop policy if exists "sesion completa dripdex" on storage.objects;
create policy "sesion completa dripdex" on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'prendas-images' or (select privado.sesion_completa()))
  with check (bucket_id <> 'prendas-images' or (select privado.sesion_completa()));

-- 4. Eliminar la propia cuenta. Exige haber escrito la contraseña hace menos de
--    5 minutos, para que un token robado no baste. Lo demás se borra en cascada.
create or replace function public.borrar_cuenta() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not privado.sesion_completa() then
    raise exception 'sesion_requerida';
  end if;
  if not exists (
    select 1 from auth.sessions
    where user_id = auth.uid() and created_at > now() - interval '5 minutes'
  ) then
    raise exception 'confirma_contrasena';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;
revoke all on function public.borrar_cuenta() from public, anon;
grant execute on function public.borrar_cuenta() to authenticated;

commit;

-- Comprobación: cuentas y cuántas prendas tiene cada una en la nube.
select u.email, u.created_at, count(p.id) as prendas
from auth.users u left join public.prendas p on p.user_id = u.id
group by u.id order by u.created_at;
