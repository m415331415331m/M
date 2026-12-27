const ARABIC_INDIC_ZERO = 0x0660;
const EXTENDED_ARABIC_INDIC_ZERO = 0x06f0;

export function normalizeDigits(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code >= ARABIC_INDIC_ZERO && code <= ARABIC_INDIC_ZERO + 9) {
      out += String(code - ARABIC_INDIC_ZERO);
    } else if (code >= EXTENDED_ARABIC_INDIC_ZERO && code <= EXTENDED_ARABIC_INDIC_ZERO + 9) {
      out += String(code - EXTENDED_ARABIC_INDIC_ZERO);
    } else {
      out += raw[i];
    }
  }
  return out;
}

export function normalizePhone(raw: unknown, defaultCountryPrefix = '+967'): string {
  const cleaned = normalizeDigits(String(raw ?? ''))
    .replace(/[\u200e\u200f\u202a-\u202e\s\-().]/g, '')
    .trim();
  if (!cleaned) return '';

  const hadPlus = cleaned.startsWith('+');
  const hadDoubleZero = cleaned.startsWith('00');
  const digits = cleaned.replace(/[^0-9]/g, '');
  if (digits.length < 7 || digits.length > 15) return '';

  if (hadDoubleZero && digits.startsWith('00') && digits.length > 9) {
    return `+${digits.slice(2)}`;
  }

  // Yemen canonical E.164 normalization (+9677XXXXXXXX)
  if (digits.startsWith('967') && digits.length >= 12) {
    return `+${digits}`;
  }
  if (digits.length === 10 && digits.startsWith('07')) {
    return `${defaultCountryPrefix}${digits.slice(1)}`;
  }
  if (digits.length === 9 && digits.startsWith('7')) {
    return `${defaultCountryPrefix}${digits}`;
  }

  if (hadPlus) {
    return `+${digits}`;
  }
  return `${defaultCountryPrefix}${digits.replace(/^0+/, '')}`;
}

export function isValidPhoneInput(raw: unknown): boolean {
  return normalizePhone(raw).length >= 9;
}

export function extractPhoneDigitsVariants(raw: unknown): {
  canonical: string;
  rawDigits: string;
  localDigits: string;
  variants: string[];
} {
  const normalizedInput = normalizeDigits(String(raw ?? '')).trim();
  const canonical = normalizePhone(normalizedInput);
  const rawDigits = normalizedInput.replace(/[^0-9]/g, '');
  const without00 = rawDigits.startsWith('00') ? rawDigits.slice(2) : rawDigits;
  const localDigits = without00.replace(/^(967|0)/, '');

  const variants = new Set<string>();
  if (normalizedInput) variants.add(normalizedInput);
  if (canonical) variants.add(canonical);
  if (rawDigits) variants.add(rawDigits);
  if (without00) variants.add(without00);
  if (localDigits.length >= 7) {
    variants.add(localDigits);
    variants.add(`0${localDigits}`);
    variants.add(`967${localDigits}`);
    variants.add(`+967${localDigits}`);
    variants.add(`00967${localDigits}`);
  }

  return {
    canonical,
    rawDigits,
    localDigits,
    variants: Array.from(variants),
  };
}

export function normalizeEntityName(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function isDuplicateStoreNameInCity(
  candidateNameAr: unknown,
  candidateNameEn: unknown,
  candidateCity: unknown,
  existingStores: ReadonlyArray<{ nameAr?: string | null; nameEn?: string | null; city?: string | null }>,
): boolean {
  const arKey = normalizeEntityName(candidateNameAr);
  const enKey = normalizeEntityName(candidateNameEn);
  const cityKey = normalizeEntityName(candidateCity);
  if (!arKey && !enKey) return false;

  return existingStores.some((st) => {
    const stCity = normalizeEntityName(st.city);
    if (cityKey && stCity && stCity !== cityKey) return false;
    const stAr = normalizeEntityName(st.nameAr);
    const stEn = normalizeEntityName(st.nameEn);
    return Boolean((arKey && (stAr === arKey || stEn === arKey)) || (enKey && (stAr === enKey || stEn === enKey)));
  });
}
