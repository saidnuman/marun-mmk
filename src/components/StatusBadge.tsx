import { getMemberEmailList } from '../lib/emailUtils';
import type { MemberRole, TeamStatus } from '../types/database';

export function TeamStatusBadge({ status }: { status: TeamStatus }) {
  const styles: Record<TeamStatus, string> = {
    Aktif: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    Pasif: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    Belirsiz: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  };

  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}>
      {status}
    </span>
  );
}

export function RoleBadge({ role }: { role: MemberRole | string }) {
  const isCaptain = role === 'Takım Kaptanı';
  const isLead = role.includes('Başkanı') || role === 'Kaptan Yardımcısı';
  const isUnitMember = role.includes('Birimi');

  const cls = isCaptain
    ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800 font-semibold'
    : isLead
      ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800'
      : isUnitMember
        ? 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800'
        : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';

  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs ${cls}`}>
      {role}
    </span>
  );
}

export function IsgBadge({ status }: { status: boolean | null }) {
  if (status === null) {
    return <span className="text-xs text-slate-400 dark:text-slate-500">—</span>;
  }
  return status ? (
    <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
      Tamamlandı
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
      Eksik
    </span>
  );
}

export function MemberEmailCell({
  email,
  secondaryEmail,
  muted = false,
}: {
  email?: string | null;
  secondaryEmail?: string | null;
  muted?: boolean;
}) {
  const emails = getMemberEmailList(email, secondaryEmail);

  if (emails.length === 0) {
    return (
      <span className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
        E-posta yok
      </span>
    );
  }

  return (
    <div className="flex flex-col gap-0.5 leading-snug">
      {emails.map((addr, idx) => (
        <span
          key={addr}
          className={
            idx === 0
              ? muted
                ? 'text-slate-400 break-all'
                : 'text-slate-600 dark:text-slate-300 break-all'
              : 'text-[11px] text-slate-500 dark:text-slate-400 break-all'
          }
        >
          {addr}
        </span>
      ))}
    </div>
  );
}
