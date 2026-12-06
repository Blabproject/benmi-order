/** LINE issues the account identity and the audience. A profile ID from the browser proves neither. */
export async function verifyLineCustomer(token: string, liffId: string): Promise<string | null> {
  const channel = liffId.split('-')[0];
  if (!channel || !token || token.length > 4096 || /\s/.test(token)) return null;

  const signal = AbortSignal.timeout(7000);
  const verificationUrl = new URL('https://api.line.me/oauth2/v2.1/verify');
  verificationUrl.searchParams.set('access_token', token);
  const verification = await fetch(verificationUrl, { signal });
  if (!verification.ok) {
    if (verification.status >= 429) throw new Error('LINE_IDENTITY_UNAVAILABLE');
    return null;
  }
  const { client_id, expires_in } = await verification.json() as { client_id: string; expires_in: number };
  if (String(client_id) !== channel || !(expires_in > 0)) return null;

  const profile = await fetch('https://api.line.me/v2/profile', { headers: { Authorization: 'Bearer ' + token }, signal });
  if (!profile.ok) {
    if (profile.status >= 429) throw new Error('LINE_IDENTITY_UNAVAILABLE');
    return null;
  }
  const { userId } = await profile.json() as { userId?: string };
  return userId && /^U[0-9a-f]{32}$/i.test(userId) ? userId : null;
}
