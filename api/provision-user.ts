import { createClient } from '@supabase/supabase-js';
import { isRealEmailDomain } from '../src/lib/validations.js';
import type { StaffUserRequest } from '../src/types/staffUser';
import type { VercelRequest, VercelResponse } from './_lib/types';
import { isAuthError, verifyAuth } from './_lib/verifyAuth.js';

type AdminRequest = Extract<StaffUserRequest, { kind: 'admin' }>;
type AthleteRequest = Extract<StaffUserRequest, { kind: 'athlete' }>;

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function readText(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function parseRequest(value: unknown): StaffUserRequest | { error: string } {
  const body = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const nombre = readText(body.nombre);
  const email = readText(body.email).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  if (!nombre || nombre.length > 200) return { error: 'Ingresa un nombre de hasta 200 caracteres.' };
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: 'Ingresa un correo electrónico válido.' };
  }
  if (password.length < 6 || Buffer.byteLength(password) > 72) {
    return { error: 'La contraseña debe tener al menos 6 caracteres y como máximo 72 bytes.' };
  }
  const objetivo = readText(body.objetivo);
  if (objetivo.length > 1000) return { error: 'El objetivo puede tener hasta 1000 caracteres.' };

  if (body.kind === 'athlete') {
    if (!isRealEmailDomain(email)) return { error: 'Usa un correo de un proveedor admitido, como Gmail u Outlook.' };
    if (!objetivo) return { error: 'Ingresa el objetivo del atleta.' };
    if (body.modalidad !== 'remoto' && body.modalidad !== 'presencial') return { error: 'Modalidad no válida.' };
    if (body.sexo !== 'masculino' && body.sexo !== 'femenino') return { error: 'Sexo no válido.' };
    return { kind: body.kind, nombre, email, password, objetivo, modalidad: body.modalidad, sexo: body.sexo };
  }
  if (body.kind !== 'admin') return { error: 'Tipo de alta no válido.' };
  if (body.rol !== 'admin' && body.rol !== 'entrenador' && body.rol !== 'cliente') return { error: 'Rol no válido.' };

  const days = body.vigencia_dias;
  if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 9999) {
    return { error: 'La vigencia debe ser un número entero entre 1 y 9999 días.' };
  }
  const entrenador_id = body.rol === 'cliente' ? readText(body.entrenador_id).toLowerCase() : '';
  if (entrenador_id && !UUID.test(entrenador_id)) return { error: 'Entrenador no válido.' };
  const whatsapp = readText(body.whatsapp);
  const instagram = readText(body.instagram);
  if (body.rol === 'entrenador' && (!whatsapp || whatsapp.length > 40 || instagram.length > 100)) {
    return { error: 'Revisa el teléfono de contacto y el usuario de Instagram.' };
  }
  return { kind: body.kind, nombre, email, password, rol: body.rol, vigencia_dias: days, objetivo, entrenador_id, whatsapp, instagram };
}

function athleteProfile(input: AthleteRequest, coachId: string) {
  return {
    nombre: input.nombre,
    rol: 'cliente',
    objetivo: input.objetivo,
    vigencia_dias: 30,
    entrenador_id: coachId,
    modalidad: input.modalidad,
    sexo: input.sexo,
    marca: null,
  };
}

function administrativeProfile(input: AdminRequest) {
  const marca = input.rol === 'entrenador' ? {
    nombre_display: input.nombre,
    color_primario: '#91b6a1',
    color_secundario: '#0070a0',
    tipografia: 'Inter',
    eslogan: '',
    whatsapp: input.whatsapp,
    ...(input.instagram && { instagram: input.instagram }),
  } : null;

  return {
    nombre: input.nombre,
    rol: input.rol,
    objetivo: input.rol === 'cliente' ? input.objetivo : null,
    vigencia_dias: input.vigencia_dias,
    entrenador_id: input.entrenador_id || null,
    modalidad: 'remoto',
    sexo: 'masculino',
    marca,
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Método no permitido.' });
  }

  try {
    const auth = await verifyAuth(req);
    if (isAuthError(auth)) return res.status(auth.status).json({ error: auth.error });

    const input = parseRequest(req.body);
    if ('error' in input) return res.status(400).json(input);

    const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
    if (!url || !serviceKey || !anonKey) {
      return res.status(503).json({ error: 'El alta de usuarios no está disponible.' });
    }

    const client = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const actorRole = input.kind === 'admin' ? 'admin' : 'entrenador';
    const profile = input.kind === 'admin' ? administrativeProfile(input) : athleteProfile(input, auth.user.id);
    const { data: permission, error: permissionError } = await client.rpc('check_staff_user_creation', {
      p_actor_id: auth.user.id,
      p_actor_role: actorRole,
      p_trainer_id: profile.entrenador_id,
      p_modality: profile.modalidad,
    });

    if (permissionError) {
      console.error('Staff provisioning preflight failed', permissionError.code);
      return res.status(503).json({ error: 'El alta de usuarios no está disponible.' });
    }
    if (permission === 'trainer_unavailable') {
      return res.status(409).json({ error: 'El entrenador no tiene un cupo disponible para esa modalidad o su membresía está inactiva.' });
    }
    if (permission !== 'allowed') {
      return res.status(403).json({ error: 'Tu cuenta no tiene permisos para realizar esta alta.' });
    }

    // Keep the project's existing email confirmation policy for staff-created accounts.
    const settingsResponse = await fetch(`${url.replace(/\/$/, '')}/auth/v1/settings`, {
      headers: { apikey: anonKey },
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    const settings = settingsResponse.ok ? await settingsResponse.json() : null;
    if (typeof settings?.mailer_autoconfirm !== 'boolean') {
      return res.status(503).json({ error: 'No se pudo comprobar la configuración de confirmación por correo.' });
    }

    const { data, error } = await client.auth.admin.createUser({
      email: input.email,
      password: input.password,
      email_confirm: settings.mailer_autoconfirm,
      app_metadata: { staff_provisioning: { actor_id: auth.user.id, actor_role: actorRole } },
      user_metadata: { staff_profile: profile },
    });
    if (error || !data.user) {
      if (input.kind === 'admin' && (error?.code === 'email_exists' || error?.code === 'user_already_exists')) {
        return res.status(409).json({ error: 'Ya existe una cuenta con ese correo.' });
      }
      if (error?.code === 'weak_password') {
        return res.status(400).json({ error: 'La contraseña no cumple los requisitos de seguridad.' });
      }
      if (error?.status && error.status < 500) {
        return res.status(400).json({ error: input.kind === 'athlete'
          ? 'No se pudo crear la cuenta. Revisa los datos o usa Vincular existente.'
          : 'No se pudo crear la cuenta. Revisa los datos ingresados.' });
      }
      console.error('Staff Auth creation failed', error?.code);
      return res.status(502).json({ error: 'No se pudo completar el alta. Revisa los cupos o vuelve a intentarlo.' });
    }

    const { marca, ...expected } = profile;
    const { data: saved, error: profileError } = await client.from('profiles')
      .select('email, nombre, rol, objetivo, vigencia_dias, entrenador_id, modalidad, sexo, marca, onboarding_completado')
      .eq('id', data.user.id)
      .single();
    if (profileError || !saved || saved.email !== data.user.email || !saved.onboarding_completado
      || Object.entries(expected).some(([key, value]) => saved[key as keyof typeof expected] !== value)
      || (marca && Object.entries(marca).some(([key, value]) => saved.marca?.[key] !== value))) {
      console.error('Staff profile verification failed', profileError?.code);
      return res.status(502).json({ error: 'No se pudo verificar el perfil. Revisa la lista de usuarios antes de intentar otra alta.' });
    }

    if (settings.mailer_autoconfirm) return res.status(201).json({ confirmation: 'not_required' });

    // Admin creation does not dispatch mail. Keep email ownership verification
    // and report delivery submission separately from account creation.
    const { error: confirmationError } = await client.auth.resend({ type: 'signup', email: input.email })
      .catch(() => ({ error: { code: 'request_failed' } }));
    if (confirmationError) console.error('Staff confirmation request failed', confirmationError.code);

    return res.status(201).json({ confirmation: confirmationError ? 'pending' : 'requested' });
  } catch {
    return res.status(502).json({ error: 'No se pudo confirmar el alta en este momento.' });
  }
}
