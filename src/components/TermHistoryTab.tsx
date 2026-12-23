import { Fragment, useMemo, useState } from 'react';
import {
  CalendarArrowUp,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FolderOpen,
  Lock,
  Users,
} from 'lucide-react';
import type { AcademicTerm, TermSnapshot } from '../types/database';
import { IsgBadge, MemberEmailCell, RoleBadge, TeamStatusBadge } from './StatusBadge';

interface TermHistoryTabProps {
  terms: AcademicTerm[];
  snapshots: TermSnapshot[];
  activeTerm: AcademicTerm | null;
  canManageTerms?: boolean;
  canViewTcNo?: boolean;
  onOpenTransitionModal: () => void;
}

export function TermHistoryTab({
  terms,
  snapshots,
  activeTerm,
  canManageTerms = false,
  canViewTcNo = false,
  onOpenTransitionModal,
}: TermHistoryTabProps) {
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string>(snapshots[0]?.id ?? '');
  const [expandedTeamId, setExpandedTeamId] = useState<string | null>(null);

  const termMap = useMemo(() => new Map(terms.map((t) => [t.id, t])), [terms]);

  const effectiveSnapshotId = useMemo(() => {
    if (selectedSnapshotId && snapshots.some((s) => s.id === selectedSnapshotId)) {
      return selectedSnapshotId;
    }
    return snapshots[0]?.id ?? '';
  }, [selectedSnapshotId, snapshots]);

  const selectedSnapshot = useMemo(
    () => snapshots.find((s) => s.id === effectiveSnapshotId) ?? null,
    [snapshots, effectiveSnapshotId],
  );

  const selectedTerm = selectedSnapshot ? termMap.get(selectedSnapshot.term_id) ?? null : null;

  const snapshotStats = useMemo(() => {
    if (!selectedSnapshot) return { teamCount: 0, memberCount: 0, isgOk: 0, isgPct: 0, formerCount: 0 };
    const teamsList = selectedSnapshot.teams_snapshot ?? [];
    const memberCount = teamsList.reduce((acc, t) => acc + (t.member_count ?? t.members?.length ?? 0), 0);
    const isgOk = teamsList.reduce((acc, t) => acc + (t.isg_completed_count ?? 0), 0);
    const isgPct = memberCount > 0 ? Math.round((isgOk / memberCount) * 100) : 0;
    return {
      teamCount: teamsList.length,
      memberCount,
      isgOk,
      isgPct,
      formerCount: (selectedSnapshot.former_members_snapshot ?? []).length,
    };
  }, [selectedSnapshot]);

  return (
    <div className="space-y-5">
      {/* Üst Aktif Dönem Çubuğu */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-sky-600 dark:text-sky-400" />
              Dönem Geçmişi ve Sezon Yönetimi
            </h2>
            {activeTerm && (
              <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                Aktif Dönem: {activeTerm.label}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Kapanan dönemlerin salt okunur arşivlerini inceleyebilir veya yeni döneme kontrollü geçiş yapabilirsiniz.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTerm?.drive_folder_id && (
            <a
              href={`https://drive.google.com/drive/folders/${activeTerm.drive_folder_id}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <FolderOpen className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              Aktif Dönem Drive
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
          {canManageTerms && (
            <button
              type="button"
              disabled={!activeTerm}
              onClick={onOpenTransitionModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
            >
              <CalendarArrowUp className="h-4 w-4" />
              Yeni Döneme Geç
            </button>
          )}
        </div>
      </div>

      {snapshots.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900">
          <CalendarClock className="mx-auto h-8 w-8 text-slate-400 mb-2" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            Henüz kapanmış dönem arşivi bulunmuyor.
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            İlk dönem geçişini yaptığınızda kapanan dönemin salt okunur anlık görüntüsü burada listelenir.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Sol: Kapanmış Dönemler */}
          <div className="lg:col-span-3 rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
            <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
              Arşivlenen Dönemler ({snapshots.length})
            </div>
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {snapshots.map((snap) => {
                const isSelected = snap.id === effectiveSnapshotId;
                return (
                  <li key={snap.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSnapshotId(snap.id);
                        setExpandedTeamId(null);
                      }}
                      className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-sky-50/80 border-l-4 border-sky-600 dark:bg-sky-950/40 dark:border-sky-400'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="font-semibold text-sm text-slate-900 dark:text-white">
                        {snap.term_label}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        Kapanış: {new Date(snap.created_at).toLocaleDateString('tr-TR')} •{' '}
                        {(snap.teams_snapshot ?? []).length} takım
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Sağ: Seçili Dönem Salt Okunur İnceleme */}
          {selectedSnapshot && (
            <div className="lg:col-span-9 space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                        {selectedSnapshot.term_label} Dönemi Arşivi
                      </h3>
                      <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        <Lock className="h-3 w-3" />
                        Salt Okunur
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Arşivleme: {new Date(selectedSnapshot.created_at).toLocaleString('tr-TR')} • İşlemi yapan:{' '}
                      {selectedSnapshot.created_by_email}
                    </p>
                  </div>

                  {selectedTerm?.drive_folder_id && (
                    <a
                      href={`https://drive.google.com/drive/folders/${selectedTerm.drive_folder_id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      Dönem Drive Klasörü
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>

                <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Toplam Takım</div>
                    <div className="text-lg font-bold text-slate-900 dark:text-white">
                      {snapshotStats.teamCount}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Toplam Üye</div>
                    <div className="text-lg font-bold text-slate-900 dark:text-white">
                      {snapshotStats.memberCount}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">İSG Tamamlanma</div>
                    <div className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
                      %{snapshotStats.isgPct} ({snapshotStats.isgOk}/{snapshotStats.memberCount})
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Eski Üye Arşivi</div>
                    <div className="text-lg font-bold text-slate-900 dark:text-white">
                      {snapshotStats.formerCount}
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
                <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                  <Users className="h-4 w-4 text-slate-500" />
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Dönem Kapanış Takımları ({(selectedSnapshot.teams_snapshot ?? []).length})
                  </h4>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-3">Takım</th>
                        <th className="px-4 py-3">Kategori</th>
                        <th className="px-4 py-3">Kaptan(lar)</th>
                        <th className="px-4 py-3">Üye</th>
                        <th className="px-4 py-3">İSG Oranı</th>
                        <th className="px-4 py-3">Durum</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {(selectedSnapshot.teams_snapshot ?? []).map((team) => {
                        const isExpanded = expandedTeamId === team.id;
                        const count = team.member_count ?? team.members?.length ?? 0;
                        const isgOk = team.isg_completed_count ?? 0;
                        const pct = count > 0 ? Math.round((isgOk / count) * 100) : 0;

                        return (
                          <Fragment key={team.id}>
                            <tr
                              onClick={() => setExpandedTeamId(isExpanded ? null : team.id)}
                              className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                            >
                              <td className="px-4 py-3 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5">
                                  {isExpanded ? (
                                    <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                                  ) : (
                                    <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                                  )}
                                  {team.name}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                                {team.category || '—'}
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                                {(team.captains ?? []).join(', ') || '—'}
                              </td>
                              <td className="px-4 py-3 text-xs font-medium text-slate-700 dark:text-slate-200">
                                {count}
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                                %{pct} ({isgOk}/{count})
                              </td>
                              <td className="px-4 py-3">
                                <TeamStatusBadge status={team.status} />
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr key={`${team.id}-members`} className="bg-slate-50/70 dark:bg-slate-950/40">
                                <td colSpan={6} className="px-5 py-3">
                                  {team.members && team.members.length > 0 ? (
                                    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                                      <table className="w-full text-left text-xs">
                                        <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                                          <tr>
                                            <th className="px-3 py-2">Ad-Soyad</th>
                                            <th className="px-3 py-2">Görev</th>
                                            <th className="px-3 py-2">İletişim</th>
                                            <th className="px-3 py-2">Öğrenci / Bölüm</th>
                                            {canViewTcNo && <th className="px-3 py-2">T.C. Kimlik No</th>}
                                            <th className="px-3 py-2">İSG</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                                          {team.members.map((m) => (
                                            <tr key={m.id}>
                                              <td className="px-3 py-2 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                                                {m.full_name}
                                              </td>
                                              <td className="px-3 py-2 whitespace-nowrap">
                                                <RoleBadge role={m.role as never} />
                                              </td>
                                              <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                                                <div className="flex flex-col gap-0.5">
                                                  <div>{m.phone || '—'}</div>
                                                  <MemberEmailCell
                                                    email={m.email}
                                                    secondaryEmail={m.secondary_email}
                                                    muted
                                                  />
                                                </div>
                                              </td>
                                              <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                                                <div>{m.student_no || '—'}</div>
                                                <div className="text-slate-400">{m.department || ''}</div>
                                              </td>
                                              {canViewTcNo && (
                                                <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                                  {m.tc_no || '—'}
                                                </td>
                                              )}
                                              <td className="px-3 py-2 whitespace-nowrap">
                                                <IsgBadge status={m.isg_status} />
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  ) : (
                                    <p className="text-xs text-slate-500">Bu takımda kayıtlı üye yoktu.</p>
                                  )}
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
