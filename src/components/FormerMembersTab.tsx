import { useMemo, useState } from 'react';
import { Archive, FileSpreadsheet, Search } from 'lucide-react';
import { downloadFormerMembersExcel } from '../lib/exportExcel';
import { useToast } from '../contexts/ToastContext';
import type { FormerMember } from '../types/database';
import { IsgBadge, MemberEmailCell, RoleBadge } from './StatusBadge';

interface FormerMembersTabProps {
  formerMembers: FormerMember[];
  activeSeasonLabel?: string;
  canExport?: boolean;
  canViewTcNo?: boolean;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('tr-TR');
  } catch {
    return '—';
  }
}

export function FormerMembersTab({
  formerMembers,
  activeSeasonLabel,
  canExport = false,
  canViewTcNo = false,
}: FormerMembersTabProps) {
  const { showToast } = useToast();
  const [search, setSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState('ALL');

  const teamNames = useMemo(() => {
    const set = new Set<string>();
    for (const fm of formerMembers) {
      if (fm.team_name?.trim()) set.add(fm.team_name.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [formerMembers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr');
    return formerMembers.filter((fm) => {
      if (teamFilter !== 'ALL' && fm.team_name.trim() !== teamFilter) return false;
      if (!q) return true;
      return (
        fm.full_name.toLocaleLowerCase('tr').includes(q) ||
        (fm.email ?? '').toLocaleLowerCase('tr').includes(q) ||
        (fm.secondary_email ?? '').toLocaleLowerCase('tr').includes(q) ||
        (fm.phone ?? '').toLocaleLowerCase('tr').includes(q) ||
        (canViewTcNo && (fm.tc_no ?? '').includes(q)) ||
        (fm.student_no ?? '').toLocaleLowerCase('tr').includes(q) ||
        (fm.department ?? '').toLocaleLowerCase('tr').includes(q) ||
        fm.team_name.toLocaleLowerCase('tr').includes(q) ||
        fm.role.toLocaleLowerCase('tr').includes(q)
      );
    });
  }, [formerMembers, search, teamFilter]);

  const handleDownloadExcel = () => {
    if (!canExport) return;
    try {
      downloadFormerMembersExcel(filtered, activeSeasonLabel);
      showToast('eski_uyeler_tumdonem.xlsx indirildi.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Excel indirilemedi.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Archive className="h-4 w-4 text-slate-500" />
            Eski Üyeler Arşivi ({formerMembers.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Takımlardan ayrılan veya çıkarılan üyeler kronolojik olarak arşivlenir. Yalnızca Süper Admin görebilir.
          </p>
        </div>

        {canExport && (
          <button
            type="button"
            onClick={handleDownloadExcel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60 cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Excel İndir (eski_uyeler_tumdonem.xlsx)
          </button>
        )}
      </div>

      {/* Arama & Takım Filtresi */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="sm:col-span-2 relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              canViewTcNo
                ? 'Ad-Soyad, T.C., öğrenci no, bölüm, e-posta veya takım ara...'
                : 'Ad-Soyad, öğrenci no, bölüm, e-posta veya takım ara...'
            }
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
        </div>
        <select
          value={teamFilter}
          onChange={(e) => setTeamFilter(e.target.value)}
          aria-label="Takım Filtresi"
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
        >
          <option value="ALL">Tüm Takımlar ({formerMembers.length})</option>
          {teamNames.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Ad-Soyad</th>
                {canViewTcNo && <th className="px-4 py-3">T.C. Kimlik No</th>}
                <th className="px-4 py-3">Takım / Görev</th>
                <th className="px-4 py-3">İletişim</th>
                <th className="px-4 py-3">Öğrenci No / Bölüm</th>
                <th className="px-4 py-3">İSG</th>
                <th className="px-4 py-3">Başlangıç / Ayrılış</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filtered.map((fm) => (
                <tr key={fm.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                    {fm.full_name}
                  </td>
                  {canViewTcNo && (
                    <td className="px-4 py-3 text-xs font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {fm.tc_no || '—'}
                    </td>
                  )}
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="font-medium text-xs text-slate-800 dark:text-slate-200 mb-1">
                      {fm.team_name}
                    </div>
                    <RoleBadge role={fm.role} />
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                    <div className="flex flex-col gap-0.5">
                      <div>{fm.phone || '—'}</div>
                      <MemberEmailCell email={fm.email} secondaryEmail={fm.secondary_email} muted />
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                    <div>{fm.student_no || '—'}</div>
                    <div className="text-slate-400">{fm.department || ''}</div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <IsgBadge status={fm.isg_status} />
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    <div>
                      <span className="text-slate-400">Başlangıç:</span> {formatDate(fm.joined_at)}
                    </div>
                    <div>
                      <span className="text-slate-400">Ayrılış:</span>{' '}
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {formatDate(fm.left_at)}
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={canViewTcNo ? 7 : 6} className="px-4 py-10 text-center text-sm text-slate-500">
                    {formerMembers.length === 0
                      ? 'Henüz arşivlenmiş eski üye kaydı bulunmuyor.'
                      : 'Arama kriterlerine uygun eski üye bulunamadı.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
