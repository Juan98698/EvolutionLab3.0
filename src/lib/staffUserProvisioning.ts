import { supabase } from './supabaseClient';
import type { StaffUserRequest, StaffUserConfirmation } from '../types/staffUser';

export async function provisionStaffUser(request: StaffUserRequest): Promise<StaffUserConfirmation> {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session) throw new Error('La sesión ha expirado. Inicia sesión nuevamente.');

  const response = await fetch('/api/provision-user', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(request),
  });
  const result = await response.json().catch(() => null);
  const confirmation = result?.confirmation;
  if (!response.ok || (confirmation !== 'not_required' && confirmation !== 'requested' && confirmation !== 'pending')) {
    throw new Error(result?.error || 'No se pudo confirmar el alta del usuario.');
  }
  return confirmation;
}
