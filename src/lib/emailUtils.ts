export const NO_EMAIL_WARNING_TOAST =
  'Üye kaydedildi. Bu kişinin sisteme erişebilmesi için lütfen daha sonra e-posta adresini doldurmayı unutmayınız.';

export function normalizeSingleEmail(value: string | null | undefined): string | null {
  const cleaned = (value ?? '').trim().toLowerCase();
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Ana ve ek e-posta adreslerini normalize eder:
 * - Küçük harfe çevirir, boş stringleri null yapar.
 * - Ana e-posta boş, ek e-posta doluysa ek e-postayı otomatik olarak ana e-postaya taşır.
 */
export function normalizeMemberEmails(
  email?: string | null,
  secondaryEmail?: string | null,
): { email: string | null; secondary_email: string | null } {
  let primary = normalizeSingleEmail(email);
  let secondary = normalizeSingleEmail(secondaryEmail);

  if (!primary && secondary) {
    primary = secondary;
    secondary = null;
  }

  return { email: primary, secondary_email: secondary };
}

/**
 * Üyenin tanımlı e-posta adreslerini sıralı dizi olarak döndürür (0, 1 veya 2 öğe).
 */
export function getMemberEmailList(
  email?: string | null,
  secondaryEmail?: string | null,
): string[] {
  const { email: primary, secondary_email: secondary } = normalizeMemberEmails(email, secondaryEmail);
  const list: string[] = [];
  if (primary) list.push(primary);
  if (secondary && secondary !== primary) list.push(secondary);
  return list;
}

/**
 * Excel (.xlsx) ve PDF çıktıları için tek sütunda alt alta e-posta metni üretir.
 * - 2 e-posta: "mail1@gmail.com\nmail2@gmail.com"
 * - 1 e-posta: "mail1@gmail.com"
 * - 0 e-posta: "-"
 */
export function formatMemberEmailsForExport(
  email?: string | null,
  secondaryEmail?: string | null,
  emptyFallback = '-',
): string {
  const list = getMemberEmailList(email, secondaryEmail);
  return list.length > 0 ? list.join('\n') : emptyFallback;
}
