/** A connectivity failure does not mean that a password is wrong. */
export function authErrorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string' ? error.message : '';
  if (/failed to fetch|fetch failed|networkerror|network request failed|load failed|ERR_NAME_NOT_RESOLVED|ENOTFOUND/i.test(message)) {
    return 'No pudimos conectar con el servicio de acceso. Revisa tu conexión e inténtalo de nuevo en unos minutos. Si continúa, contacta con soporte.';
  }
  if (/invalid login credentials/i.test(message)) return 'El correo o la contraseña no son correctos. Revisa los datos e inténtalo de nuevo.';
  return message || fallback;
}
