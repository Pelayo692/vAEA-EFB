/** Código de 4 dígitos a partir del usuario de vAMSYS (AEA0001 → 0001); null si el usuario no tiene ningún dígito (entonces no hay bloqueo). */
export function pinFor(username) {
  const d = String(username ?? '').replace(/\D/g, '');
  return d ? d.slice(-4).padStart(4, '0') : null;
}
