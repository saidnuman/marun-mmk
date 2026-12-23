import React, { useEffect, useState } from 'react';
import { X, AlertTriangle, Plus } from 'lucide-react';
import { MEMBER_ROLE_GROUPS, type Member, type MemberRole } from '../types/database';
import { clearDraft, readDraft, writeDraft } from '../lib/draftStorage';
import { normalizeMemberEmails } from '../lib/emailUtils';

export interface MemberFormValues {
  full_name: string;
  role: MemberRole;
  phone: string;
  email: string;
  secondary_email: string;
  student_no: string;
  department: string;
  isg_status?: boolean;
  isg_form_link?: string;
  /** Yalnızca Süper Admin formunda (canEditTcNo=true) doldurulur */
  tc_no?: string;
}

interface MemberFormDraft {
  fullName: string;
  role: MemberRole;
  phone: string;
  email: string;
  secondaryEmail: string;
  showSecondaryEmail: boolean;
  studentNo: string;
  department: string;
  isgStatus: boolean;
  isgFormLink: string;
}

interface MemberFormModalProps {
  title: string;
  initial?: Partial<Member>;
  canEditIsg: boolean;
  canEditTcNo?: boolean;
  existingCaptainCountExcludingSelf: number;
  draftKey?: string;
  onClose: () => void;
  onSave: (values: MemberFormValues) => Promise<void> | void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TC_NO_RE = /^[0-9]{11}$/;

export function MemberFormModal({
  title,
  initial,
  canEditIsg,
  canEditTcNo = false,
  existingCaptainCountExcludingSelf,
  draftKey,
  onClose,
  onSave,
}: MemberFormModalProps) {
  const savedDraft = readDraft<MemberFormDraft>(draftKey);
  const [fullName, setFullName] = useState(savedDraft?.fullName ?? initial?.full_name ?? '');
  const [role, setRole] = useState<MemberRole>(savedDraft?.role ?? initial?.role ?? 'Üye');
  const [phone, setPhone] = useState(savedDraft?.phone ?? initial?.phone ?? '');
  const [email, setEmail] = useState(savedDraft?.email ?? initial?.email ?? '');
  const initialSecondary = savedDraft?.secondaryEmail ?? initial?.secondary_email ?? '';
  const [secondaryEmail, setSecondaryEmail] = useState(initialSecondary);
  const [showSecondaryEmail, setShowSecondaryEmail] = useState(
    savedDraft?.showSecondaryEmail ?? Boolean(initialSecondary.trim()),
  );
  const [studentNo, setStudentNo] = useState(savedDraft?.studentNo ?? initial?.student_no ?? '');
  const [department, setDepartment] = useState(savedDraft?.department ?? initial?.department ?? '');
  // Güvenlik: T.C. Kimlik No hiçbir zaman sessionStorage taslağına yazılmaz
  const [tcNo, setTcNo] = useState(canEditTcNo ? (initial?.tc_no ?? '') : '');
  const [isgStatus, setIsgStatus] = useState(savedDraft?.isgStatus ?? Boolean(initial?.isg_status));
  const [isgFormLink, setIsgFormLink] = useState(savedDraft?.isgFormLink ?? initial?.isg_form_link ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!draftKey) return;
    writeDraft<MemberFormDraft>(draftKey, {
      fullName,
      role,
      phone,
      email,
      secondaryEmail,
      showSecondaryEmail,
      studentNo,
      department,
      isgStatus,
      isgFormLink,
    });
  }, [
    draftKey,
    fullName,
    role,
    phone,
    email,
    secondaryEmail,
    showSecondaryEmail,
    studentNo,
    department,
    isgStatus,
    isgFormLink,
  ]);

  const handleCancel = () => {
    clearDraft(draftKey);
    onClose();
  };

  const isCaptainSelected = role === 'Takım Kaptanı';
  const captainLimitReached = isCaptainSelected && existingCaptainCountExcludingSelf >= 2;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!fullName.trim()) {
      setError('Ad-Soyad alanı zorunludur.');
      return;
    }

    const rawPrimary = email.trim().toLowerCase();
    const rawSecondary = showSecondaryEmail ? secondaryEmail.trim().toLowerCase() : '';

    if (rawPrimary && !EMAIL_RE.test(rawPrimary)) {
      setError('Geçerli bir ana e-posta adresi giriniz.');
      return;
    }

    if (rawSecondary && !EMAIL_RE.test(rawSecondary)) {
      setError('Geçerli bir ek e-posta adresi giriniz.');
      return;
    }

    if (rawPrimary && rawSecondary && rawPrimary === rawSecondary) {
      setError('Ana e-posta ve ek e-posta aynı olamaz.');
      return;
    }

    // Ana e-posta silinir ama ek e-posta dolu bırakılırsa ek e-posta otomatik olarak ana e-postaya taşınır
    const normalized = normalizeMemberEmails(rawPrimary, rawSecondary);

    if (isCaptainSelected) {
      if (existingCaptainCountExcludingSelf >= 2) {
        setError('Bir takımda en fazla 2 adet Takım Kaptanı bulunabilir.');
        return;
      }
      if (!normalized.email || !EMAIL_RE.test(normalized.email)) {
        setError('Takım Kaptanı rolü için geçerli bir e-posta (Gmail) adresi girilmesi zorunludur.');
        return;
      }
    }

    if (canEditTcNo && tcNo.trim() && !TC_NO_RE.test(tcNo.trim())) {
      setError('T.C. Kimlik No 11 haneli rakamlardan oluşmalıdır (veya boş bırakılabilir).');
      return;
    }

    try {
      setSaving(true);
      const payload: MemberFormValues = {
        full_name: fullName.trim(),
        role,
        phone: phone.trim(),
        email: normalized.email ?? '',
        secondary_email: normalized.secondary_email ?? '',
        student_no: studentNo.trim(),
        department: department.trim(),
      };
      if (canEditIsg) {
        payload.isg_status = isgStatus;
        payload.isg_form_link = isgFormLink.trim();
      }
      if (canEditTcNo) {
        payload.tc_no = tcNo.trim();
      }
      await onSave(payload);
      clearDraft(draftKey);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kayıt sırasında hata oluştu.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900 max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h2>
          <button
            type="button"
            onClick={handleCancel}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Ad-Soyad <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Görev <span className="text-rose-500">*</span>
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as MemberRole)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                {MEMBER_ROLE_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.roles.map((r) => (
                      <option
                        key={r}
                        value={r}
                        disabled={r === 'Takım Kaptanı' && existingCaptainCountExcludingSelf >= 2}
                      >
                        {r}
                        {r === 'Takım Kaptanı' && existingCaptainCountExcludingSelf >= 2
                          ? ' (Maks. 2 Kaptan Dolu)'
                          : ''}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>

              {isCaptainSelected && (
                <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span>
                    Önerilen: Sadece zorunlu durumlarda Takım Kaptanı atayınız (düzenleme yetkisi verir); diğer
                    durumlarda Üye veya Birim Başkanı seçiniz.
                  </span>
                </div>
              )}
            </div>

            <div className="sm:col-span-2 space-y-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Ana E-posta (Gmail){' '}
                  {isCaptainSelected ? (
                    <span className="text-rose-500">*</span>
                  ) : (
                    <span className="font-normal text-slate-400">(Opsiyonel)</span>
                  )}
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required={isCaptainSelected && !secondaryEmail.trim()}
                  placeholder="ornek@gmail.com"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              {!showSecondaryEmail ? (
                <button
                  type="button"
                  onClick={() => setShowSecondaryEmail(true)}
                  className="inline-flex items-center gap-1 rounded-md border border-dashed border-slate-300 px-2.5 py-1 text-xs font-medium text-sky-700 hover:border-sky-400 hover:bg-sky-50 dark:border-slate-700 dark:text-sky-400 dark:hover:border-sky-600 dark:hover:bg-sky-950/40 cursor-pointer transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Ek Mail Ekle
                </button>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Ek E-posta <span className="font-normal text-slate-400">(İsteğe bağlı — maks. 2 e-posta)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setSecondaryEmail('');
                        setShowSecondaryEmail(false);
                      }}
                      title="Ek e-postayı kaldır"
                      aria-label="Ek e-postayı kaldır"
                      className="inline-flex items-center gap-0.5 rounded p-1 text-xs text-slate-400 hover:bg-slate-200 hover:text-rose-600 dark:hover:bg-slate-800 dark:hover:text-rose-400 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <input
                    type="email"
                    value={secondaryEmail}
                    onChange={(e) => setSecondaryEmail(e.target.value)}
                    placeholder="ikinci.hesap@gmail.com"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Kullanıcı her iki Google hesabıyla da aynı üye profili olarak giriş yapabilir.
                  </p>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Telefon</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="05XX XXX XX XX"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Öğrenci No</label>
              <input
                type="text"
                value={studentNo}
                onChange={(e) => setStudentNo(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Bölüm</label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="Mekatronik Mühendisliği"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            {canEditTcNo && (
              <div className="sm:col-span-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  T.C. Kimlik No (Opsiyonel — Yalnızca Kurucu &amp; Tam Yetkili)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={11}
                  value={tcNo}
                  onChange={(e) => setTcNo(e.target.value.replace(/\D/g, '').slice(0, 11))}
                  placeholder="11 haneli T.C. Kimlik No (isteğe bağlı)"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Gizli tutulur; kaptanlar ve üyeler göremez, PDF çıktılarında yer almaz.
                </p>
              </div>
            )}

            {canEditIsg && (
              <>
                <div className="sm:col-span-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                  <label className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isgStatus}
                      onChange={(e) => setIsgStatus(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                    />
                    İSG Durumu Tamamlandı
                  </label>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    İSG Form Linki
                  </label>
                  <input
                    type="url"
                    value={isgFormLink}
                    onChange={(e) => setIsgFormLink(e.target.value)}
                    placeholder="https://drive.google.com/..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              </>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={handleCancel}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              İptal
            </button>
            <button
              type="submit"
              disabled={saving || captainLimitReached}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
            >
              {saving ? 'Kaydediliyor...' : 'Kaydet'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
