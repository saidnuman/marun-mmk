import { ChevronRight } from 'lucide-react';
import type { Member, Team } from '../types/database';
import { TeamStatusBadge } from './StatusBadge';

interface TeamsOverviewTabProps {
  teams: Team[];
  allMembers: Member[];
  pendingTeamIds: Set<string>;
  onSelectTeam: (teamId: string) => void;
}

export function TeamsOverviewTab({
  teams,
  allMembers,
  pendingTeamIds,
  onSelectTeam,
}: TeamsOverviewTabProps) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Genel Özet — Takımlar &amp; Kaptanlar ({teams.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Detaylarını ve üye listesini görüntülemek için herhangi bir takım satırına tıklayın.
          </p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
            <tr>
              <th className="px-4 py-3">Takım Adı</th>
              <th className="px-4 py-3">Kategori</th>
              <th className="px-4 py-3">Takım Kaptanı</th>
              <th className="px-4 py-3">Kaptan İrtibat No</th>
              <th className="px-4 py-3 text-center">Kişi Sayısı</th>
              <th className="px-4 py-3 text-center">İSG Durumu</th>
              <th className="px-4 py-3">Durum</th>
              <th className="px-4 py-3 w-8" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {teams.map((team) => {
              const tMembers = allMembers.filter((m) => m.team_id === team.id);
              const captains = tMembers.filter((m) => m.role === 'Takım Kaptanı');
              const isgOk = tMembers.filter((m) => m.isg_status === true).length;
              const isgAllDone = tMembers.length > 0 && isgOk === tMembers.length;
              const hasPending = pendingTeamIds.has(team.id);

              return (
                <tr
                  key={team.id}
                  onClick={() => onSelectTeam(team.id)}
                  className="hover:bg-sky-50/60 dark:hover:bg-sky-950/30 transition-colors cursor-pointer group"
                >
                  <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <span>{team.name}</span>
                      {hasPending && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/60 dark:text-amber-300">
                          Onay Bekliyor
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {team.category || '—'}
                  </td>
                  <td className="px-4 py-3">
                    {captains.length > 0 ? (
                      <div className="flex flex-col gap-1">
                        {captains.map((c) => (
                          <span
                            key={c.id}
                            className="inline-flex w-fit items-center rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-800 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
                          >
                            {c.full_name}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">Atanmamış</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {captains.length > 0 ? (
                      <div className="flex flex-col gap-1">
                        {captains.map((c) => (
                          <span key={c.id}>{c.phone || '—'}</span>
                        ))}
                      </div>
                    ) : (
                      <span>{team.contact_note || '—'}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-center font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {tMembers.length}
                  </td>
                  <td className="px-4 py-3 text-center whitespace-nowrap">
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                        isgAllDone
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : tMembers.length === 0
                            ? 'border-slate-200 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
                            : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      {isgOk}/{tMembers.length}
                    </span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <TeamStatusBadge status={team.status} />
                  </td>
                  <td className="px-4 py-3 text-right text-slate-400 group-hover:text-sky-600 dark:group-hover:text-sky-400">
                    <ChevronRight className="h-4 w-4 inline-block" />
                  </td>
                </tr>
              );
            })}
            {teams.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-500">
                  Filtreye uygun takım bulunamadı.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
