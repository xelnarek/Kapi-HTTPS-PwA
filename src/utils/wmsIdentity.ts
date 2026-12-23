export const WMS_IDENTITY_DOMAIN = 'users.kapikluska.app';

export function normalizeWmsUsername(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidWmsUsername(value: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{2,23}$/.test(normalizeWmsUsername(value));
}

export function wmsUsernameToEmail(value: string): string {
  const username = normalizeWmsUsername(value);
  if (!isValidWmsUsername(username)) {
    throw new Error('Login musi mieć 3–24 znaki: litery bez polskich znaków, cyfry, kropkę, myślnik lub podkreślenie.');
  }
  return username + '@' + WMS_IDENTITY_DOMAIN;
}

export function validateWmsPassword(value: string): boolean {
  return value.length >= 10 && value.length <= 128;
}
