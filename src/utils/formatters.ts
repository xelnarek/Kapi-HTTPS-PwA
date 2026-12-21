/**
 * WarehouseFormatters — spójne polskie formatowanie jednostek, wag i odmian.
 */
export const WarehouseFormatters = {
  /**
   * Odmiana rzeczownika „paczka”: 1 paczka / 2 paczki / 5 paczek / 22 paczki.
   */
  formatPackageCount(count: number): string {
    const abs = Math.abs(Math.trunc(count));
    const mod10 = abs % 10;
    const mod100 = abs % 100;

    let noun = 'paczek';
    if (abs === 1) {
      noun = 'paczka';
    } else if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
      noun = 'paczki';
    }
    return `${count} ${noun}`;
  },

  /**
   * Odmiana rzeczownika „wpis”: 0 wpisów / 1 wpis / 2 wpisy / 5 wpisów.
   */
  formatEntryCount(count: number): string {
    const abs = Math.abs(Math.trunc(count));
    const mod10 = abs % 10;
    const mod100 = abs % 100;

    let noun = 'wpisów';
    if (abs === 1) {
      noun = 'wpis';
    } else if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
      noun = 'wpisy';
    }
    return `${count} ${noun}`;
  },

  /**
   * Formatuje wagę w kg bez końcówek ".0" i ".00".
   */
  formatWeightKg(weightKg: number): string {
    if (!Number.isFinite(weightKg) || weightKg < 0) {
      return '0 kg';
    }
    const rounded = Math.round(weightKg * 100) / 100;
    if (Number.isInteger(rounded)) {
      return `${rounded} kg`;
    }
    const formatted = rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    return `${formatted.replace('.', ',')} kg`;
  },

  /**
   * Zwraca ujednoliconą etykietę liczby opakowań (zamiast „Ilość”).
   */
  formatPackagingCount(colliScanned: number, colliTotal: number): string {
    return `Liczba opakowań: ${colliScanned}/${Math.max(1, colliTotal)}`;
  },

  /**
   * Odmiana rzeczownika „paleta”: 1 paleta / 2 palety / 5 palet.
   */
  formatPalletCount(count: number): string {
    const abs = Math.abs(Math.trunc(count));
    const mod10 = abs % 10;
    const mod100 = abs % 100;
    let noun = 'palet';
    if (abs === 1) noun = 'paleta';
    else if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) noun = 'palety';
    return `${count} ${noun}`;
  },

  /**
   * Odmiana rzeczownika „dostawa”: 1 dostawa / 2 dostawy / 5 dostaw.
   */
  formatDeliveryCount(count: number): string {
    const abs = Math.abs(Math.trunc(count));
    const mod10 = abs % 10;
    const mod100 = abs % 100;
    let noun = 'dostaw';
    if (abs === 1) noun = 'dostawa';
    else if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) noun = 'dostawy';
    return `${count} ${noun}`;
  },

  /**
   * Odmiana rzeczownika „wydanie”: 1 wydanie / 2 wydania / 5 wydań.
   */
  formatDispatchCount(count: number): string {
    const abs = Math.abs(Math.trunc(count));
    const mod10 = abs % 10;
    const mod100 = abs % 100;
    let noun = 'wydań';
    if (abs === 1) noun = 'wydanie';
    else if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) noun = 'wydania';
    return `${count} ${noun}`;
  },

  /**
   * Formatuje wagę w kg bez końcówek ".0" i ".00"; dla braku / <= 0 zwraca „—”.
   */
  formatWeightOrDash(weightKg: number | null | undefined): string {
    if (weightKg === null || weightKg === undefined || !Number.isFinite(weightKg) || weightKg <= 0) {
      return '—';
    }
    return WarehouseFormatters.formatWeightKg(weightKg);
  },

  formatTimeShort(timestamp: number): string {
    const d = new Date(timestamp);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  },

  formatDateTimeShort(timestamp: number): string {
    const d = new Date(timestamp);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    return `${day}.${month} ${WarehouseFormatters.formatTimeShort(timestamp)}`;
  },

  formatLockRemaining(lockedUntil: number, now: number = Date.now()): string {
    const sec = Math.max(0, Math.ceil((lockedUntil - now) / 1000));
    const min = Math.floor(sec / 60);
    const rem = sec % 60;
    if (min > 0) {
      return `${min} min ${String(rem).padStart(2, '0')} s`;
    }
    return `${sec} s`;
  },
};

/**
 * Bezpieczne parsowanie liczby dziesiętnej z formularzy (akceptuje „,” oraz „.”).
 */
export function parseDecimalInput(raw: string): number | undefined {
  const trimmed = raw.trim().replace(/\s+/g, '');
  if (!trimmed) return undefined;
  const normalized = trimmed.replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return undefined;
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) return undefined;
  return Math.round(num * 100) / 100;
}
