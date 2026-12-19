import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler from '../provision-user';
import type { VercelRequest, VercelResponse } from '../_lib/types';

const mocks = vi.hoisted(() => ({
  verifyAuth: vi.fn(),
  settings: vi.fn(),
  rpc: vi.fn(),
  createUser: vi.fn(),
  profile: vi.fn(),
  resend: vi.fn(),
}));

vi.mock('../_lib/verifyAuth', () => ({
  verifyAuth: mocks.verifyAuth,
  isAuthError: (result: object) => 'error' in result,
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    rpc: mocks.rpc,
    auth: { admin: { createUser: mocks.createUser }, resend: mocks.resend },
    from: () => ({ select: () => ({ eq: () => ({ single: mocks.profile }) }) }),
  }),
}));

const staffId = '00000000-0000-4000-8000-000000000001';
const newId = '00000000-0000-4000-8000-000000000002';
const account = { nombre: 'Cuenta de prueba', email: 'alta@example.test', password: 'ClaveTemporal42' };
const admin = { ...account, kind: 'admin', rol: 'admin', vigencia_dias: 180 };

async function post(body: unknown) {
  const res = {
    status: vi.fn().mockReturnThis(),
    setHeader: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  };
  await handler({ method: 'POST', headers: {}, body } as VercelRequest, res as unknown as VercelResponse);
  return res;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://supabase.example.test');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'fake-anon-key-for-unit-test');
  vi.stubGlobal('fetch', mocks.settings);
  mocks.settings.mockResolvedValue({ ok: true, json: async () => ({ mailer_autoconfirm: false }) });
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'fake-key-for-unit-test');
  mocks.verifyAuth.mockResolvedValue({ user: { id: staffId } });
  mocks.rpc.mockResolvedValue({ data: 'allowed', error: null });
  mocks.createUser.mockResolvedValue({ data: { user: { id: newId, email: account.email } }, error: null });
  mocks.profile.mockImplementation(async () => {
    const { user_metadata, email } = mocks.createUser.mock.calls[0][0];
    return { data: { ...user_metadata.staff_profile, email, onboarding_completado: true }, error: null };
  });
  mocks.resend.mockResolvedValue({ error: null });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('POST /api/provision-user', () => {
  it('requires an authenticated actor before any provisioning call', async () => {
    mocks.verifyAuth.mockResolvedValue({ status: 401, error: 'Sesión no válida.' });
    expect((await post(admin)).status).toHaveBeenCalledWith(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it('requires authorization from the current profile, and fails closed if the migration is unavailable', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: 'forbidden', error: null });
    expect((await post(admin)).status).toHaveBeenCalledWith(403);

    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } });
    expect((await post(admin)).status).toHaveBeenCalledWith(503);
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it('honors the admin role and validity and requests email ownership confirmation', async () => {
    const res = await post(admin);
    expect(mocks.createUser).toHaveBeenCalledWith({
      email: account.email,
      password: account.password,
      email_confirm: false,
      app_metadata: { staff_provisioning: { actor_id: staffId, actor_role: 'admin' } },
      user_metadata: { staff_profile: expect.objectContaining({ rol: 'admin', vigencia_dias: 180 }) },
    });
    expect(mocks.resend).toHaveBeenCalledWith({ type: 'signup', email: account.email });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ confirmation: 'requested' });
  });

  it('retains immediate sign-in when the project automatically confirms emails', async () => {
    mocks.settings.mockResolvedValue({ ok: true, json: async () => ({ mailer_autoconfirm: true }) });
    const res = await post(admin);
    expect(mocks.createUser).toHaveBeenCalledWith(expect.objectContaining({ email_confirm: true }));
    expect(mocks.resend).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ confirmation: 'not_required' });
  });

  it('reports a confirmation email failure separately from a completed athlete account', async () => {
    mocks.createUser.mockResolvedValue({ data: { user: { id: newId, email: 'atleta@gmail.com' } }, error: null });
    mocks.resend.mockResolvedValue({ error: { code: 'over_email_send_rate_limit' } });
    const res = await post({
      ...account, email: 'atleta@gmail.com', kind: 'athlete',
      objetivo: 'Fuerza', sexo: 'femenino', modalidad: 'presencial',
    });
    expect(mocks.rpc).toHaveBeenCalledWith('check_staff_user_creation', {
      p_actor_id: staffId, p_actor_role: 'entrenador', p_trainer_id: staffId, p_modality: 'presencial',
    });
    expect(mocks.createUser).toHaveBeenCalledWith(expect.objectContaining({
      user_metadata: {
        staff_profile: expect.objectContaining({
          entrenador_id: staffId, rol: 'cliente', modalidad: 'presencial', sexo: 'femenino',
        }),
      },
    }));
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ confirmation: 'pending' });
  });

  it('reports an error if the stored profile cannot be verified', async () => {
    mocks.profile.mockResolvedValue({ data: null, error: { code: 'PGRST116' } });
    expect((await post(admin)).status).toHaveBeenCalledWith(502);
    expect(mocks.resend).not.toHaveBeenCalled();
  });
});
