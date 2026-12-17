import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Clock,
  ExternalLink,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import {
  fetchTeamMembersSafe,
  fetchTeamOpenRequest,
  fetchTeams,
  submitTeamChangeRequest,
} from '../lib/api';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  TEAM_STATUSES,
  type ChangeRequest,
  type DraftChangePayloadItem,
  type Member,
  type Team,
  type TeamStatus,
} from '../types/database';
import { Navbar } from './Navbar';
import { IsgBadge, RoleBadge, TeamStatusBadge } from './StatusBadge';
import { MemberFormModal, type MemberFormValues } from './MemberFormModal';

interface DraftMemberCreate extends MemberFormValues {
  tempId: string;
}

export function CaptainView() {
  const { profile } = useAuth();
  const { showToast } = useToast();

  const [teams, setTeams] = useState<Team[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [members, setMembers] = useState<Member[]>([]);
  const [openRequest, setOpenRequest] = useState<ChangeRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Draft states (never written directly to DB)
  const [draftStatus, setDraftStatus] = useState<TeamStatus>('Aktif');
  const [draftContactNote, setDraftContactNote] = useState('');
  const [draftCreates, setDraftCreates] = useState<DraftMemberCreate[]>([]);
  const [draftUpdates, setDraftUpdates] = useState<Record<string, MemberFormValues>>({});
  const [draftDeletes, setDraftDeletes] = useState<Set<string>>(new Set());

  // Modal state
  const [modalMode, setModalMode] = useState<
    | null
    | { type: 'create' }
    | { type: 'edit-existing'; member: Member }
    | { type: 'edit-created'; draft: DraftMemberCreate }
  >(null);

  const captainTeamIds = useMemo(() => new Set(profile?.captain_team_ids ?? []), [profile]);

  const loadTeams = useCallback(async () => {
    const allAccessible = await fetchTeams();
    const captainTeams = allAccessible.filter((t) => captainTeamIds.has(t.id));
    setTeams(captainTeams);
    setSelectedTeamId((prev) => {
      if (prev && captainTeams.some((t) => t.id === prev)) return prev;
      return captainTeams[0]?.id ?? '';
    });
  }, [captainTeamIds]);

  const resetDraftFromTeam = useCallback((team: Team | undefined) => {
    setDraftStatus(team?.status ?? 'Aktif');
    setDraftContactNote(team?.contact_note ?? '');
    setDraftCreates([]);
    setDraftUpdates({});
    setDraftDeletes(new Set());
  }, []);

  const loadTeamData = useCallback(
    async (teamId: string, teamObj?: Team) => {
      if (!teamId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [memberList, pendingReq] = await Promise.all([
          fetchTeamMembersSafe(teamId),
          fetchTeamOpenRequest(teamId),
        ]);
        setMembers(memberList);
        setOpenRequest(pendingReq);
        resetDraftFromTeam(teamObj);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Takım verileri yüklenemedi.');
      } finally {
        setLoading(false);
      }
    },
    [resetDraftFromTeam],
  );

  useEffect(() => {
    void loadTeams().catch((err) => {
      setError(err instanceof Error ? err.message : 'Takımlar yüklenemedi.');
      setLoading(false);
    });
  }, [loadTeams]);

  const currentTeam = useMemo(
    () => teams.find((t) => t.id === selectedTeamId),
    [teams, selectedTeamId],
  );

  useEffect(() => {
    if (selectedTeamId && currentTeam) {
      void loadTeamData(selectedTeamId, currentTeam);
    }
  }, [selectedTeamId, currentTeam, loadTeamData]);

  // Realtime listener: when Super Admin resolves the captain's request, auto-refresh
  useEffect(() => {
    if (!selectedTeamId) return;
    const channel = supabase
      .channel(`captain-req-${selectedTeamId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'change_requests',
          filter: `team_id=eq.${selectedTeamId}`,
        },
        () => {
          void loadTeams();
          void loadTeamData(selectedTeamId, currentTeam);
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [selectedTeamId, currentTeam, loadTeamData, loadTeams]);

  const isLocked = Boolean(openRequest);

  // Compute projected captain count for UI validation (<= 2)
  const projectedCaptainCount = useMemo(() => {
    let count = 0;
    for (const m of members) {
      if (draftDeletes.has(m.id)) continue;
      const effectiveRole = draftUpdates[m.id]?.role ?? m.role;
      if (effectiveRole === 'Takım Kaptanı') count += 1;
    }
    for (const c of draftCreates) {
      if (c.role === 'Takım Kaptanı') count += 1;
    }
    return count;
  }, [members, draftDeletes, draftUpdates, draftCreates]);

  const teamInfoChanged = useMemo(() => {
    if (!currentTeam) return false;
    return (
      draftStatus !== currentTeam.status ||
      draftContactNote.trim() !== (currentTeam.contact_note ?? '').trim()
    );
  }, [currentTeam, draftStatus, draftContactNote]);

  const totalDraftChanges = useMemo(() => {
    let n = teamInfoChanged ? 1 : 0;
    n += draftCreates.length;
    n += Object.keys(draftUpdates).filter((id) => !draftDeletes.has(id)).length;
    n += draftDeletes.size;
    return n;
  }, [teamInfoChanged, draftCreates.length, draftUpdates, draftDeletes]);

  const handleSubmitForApproval = async () => {
    if (!currentTeam || isLocked || totalDraftChanges === 0) return;

    const payloadItems: DraftChangePayloadItem[] = [];

    if (teamInfoChanged) {
      payloadItems.push({
        entity_type: 'team',
        action_type: 'update',
        target_id: currentTeam.id,
        after_data: {
          status: draftStatus,
          contact_note: draftContactNote.trim(),
        },
      });
    }

    for (const id of draftDeletes) {
      payloadItems.push({
        entity_type: 'member',
        action_type: 'delete',
        target_id: id,
      });
    }

    for (const [id, vals] of Object.entries(draftUpdates)) {
      if (draftDeletes.has(id)) continue;
      payloadItems.push({
        entity_type: 'member',
        action_type: 'update',
        target_id: id,
        after_data: {
          full_name: vals.full_name,
          role: vals.role,
          phone: vals.phone,
          email: vals.email,
          student_no: vals.student_no,
          department: vals.department,
        },
      });
    }

    for (const c of draftCreates) {
      payloadItems.push({
        entity_type: 'member',
        action_type: 'create',
        target_id: null,
        after_data: {
          full_name: c.full_name,
          role: c.role,
          phone: c.phone,
          email: c.email,
          student_no: c.student_no,
          department: c.department,
        },
      });
    }

    try {
      setSubmitting(true);
      setError(null);
      const res = await submitTeamChangeRequest(currentTeam.id, payloadItems);
      showToast(
        `Değişiklikleriniz ${res.primary_super_admin_name} onayına gönderildi.`,
        'success',
      );
      await loadTeamData(currentTeam.id, currentTeam);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Onaya gönderme başarısız oldu.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <Navbar
        teamsForSwitcher={teams}
        selectedTeamId={selectedTeamId}
        onSelectTeam={(id) => {
          setSelectedTeamId(id);
        }}
      />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-6">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        )}

        {isLocked && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3.5 text-sm text-amber-900 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-200">
            <Clock className="h-5 w-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="font-semibold">Önceki talebiniz onay bekliyor</p>
              <p className="mt-0.5 text-xs opacity-90">
                Gönderilen değişiklik talebi Süper Admin tarafından sonuçlandırılana kadar bu takımda yeni düzenleme
                yapılamaz.
              </p>
            </div>
          </div>
        )}

        {currentTeam && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2.5">
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white">{currentTeam.name}</h1>
                  <TeamStatusBadge status={currentTeam.status} />
                </div>
                {currentTeam.category && (
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{currentTeam.category}</p>
                )}
              </div>

              {!isLocked && (
                <div className="flex flex-wrap items-center gap-2">
                  {totalDraftChanges > 0 && (
                    <button
                      type="button"
                      onClick={() => resetDraftFromTeam(currentTeam)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Taslağı Sıfırla
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={totalDraftChanges === 0 || submitting}
                    onClick={() => void handleSubmitForApproval()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {submitting
                      ? 'Gönderiliyor...'
                      : `Kaydet ve Onaya Gönder${totalDraftChanges > 0 ? ` (${totalDraftChanges})` : ''}`}
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Takım Durumu (Taslak)
                </label>
                <select
                  disabled={isLocked}
                  value={draftStatus}
                  onChange={(e) => setDraftStatus(e.target.value as TeamStatus)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  {TEAM_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  İletişim / Durum Notu (Taslak)
                </label>
                <input
                  type="text"
                  disabled={isLocked}
                  value={draftContactNote}
                  onChange={(e) => setDraftContactNote(e.target.value)}
                  placeholder="Takım irtibat veya durum notu..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            </div>
          </div>
        )}

        <div className="rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Üye Listesi ({members.length - draftDeletes.size + draftCreates.length})
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                • İSG alanları yalnızca okunabilir
              </span>
            </div>

            {!isLocked && (
              <button
                type="button"
                onClick={() => setModalMode({ type: 'create' })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Üye Ekle (Taslak)
              </button>
            )}
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Yükleniyor...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Ad-Soyad</th>
                    <th className="px-4 py-3">Görev</th>
                    <th className="px-4 py-3">Telefon</th>
                    <th className="px-4 py-3">E-posta</th>
                    <th className="px-4 py-3">Öğrenci No / Bölüm</th>
                    <th className="px-4 py-3">İSG (Salt Okunur)</th>
                    {!isLocked && <th className="px-4 py-3 text-right">İşlem</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {draftCreates.map((c) => (
                    <tr key={c.tempId} className="bg-emerald-50/50 dark:bg-emerald-950/20">
                      <td className="px-4 py-3 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                        {c.full_name}
                        <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">
                          + Eklenecek
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <RoleBadge role={c.role} />
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {c.phone || '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {c.email || '—'}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                        <div>{c.student_no || '—'}</div>
                        <div className="text-slate-400">{c.department || ''}</div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <IsgBadge status={false} />
                      </td>
                      {!isLocked && (
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setModalMode({ type: 'edit-created', draft: c })}
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                              title="Düzenle"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDraftCreates((prev) => prev.filter((x) => x.tempId !== c.tempId))
                              }
                              className="rounded p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                              title="Taslak Eklemeden Vazgeç"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}

                  {members.map((m) => {
                    const isDeleted = draftDeletes.has(m.id);
                    const updated = draftUpdates[m.id];
                    const display = updated ?? m;

                    return (
                      <tr
                        key={m.id}
                        className={
                          isDeleted
                            ? 'bg-rose-50/50 opacity-60 line-through dark:bg-rose-950/20'
                            : updated
                              ? 'bg-amber-50/50 dark:bg-amber-950/20'
                              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                          {display.full_name}
                          {isDeleted && (
                            <span className="ml-2 inline-block no-underline rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-900/60 dark:text-rose-300">
                              - Silinecek
                            </span>
                          )}
                          {!isDeleted && updated && (
                            <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-900/60 dark:text-amber-300">
                              Düzenlendi
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <RoleBadge role={display.role} />
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {display.phone || '—'}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {display.email || '—'}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                          <div>{display.student_no || '—'}</div>
                          <div className="text-slate-400">{display.department || ''}</div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <IsgBadge status={m.isg_status} />
                            {m.isg_form_link && (
                              <a
                                href={m.isg_form_link}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-xs text-sky-600 hover:underline dark:text-sky-400"
                              >
                                Form <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </td>
                        {!isLocked && (
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {isDeleted ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftDeletes((prev) => {
                                    const next = new Set(prev);
                                    next.delete(m.id);
                                    return next;
                                  })
                                }
                                className="text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
                              >
                                Geri Al
                              </button>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setModalMode({ type: 'edit-existing', member: m })}
                                  className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                                  title="Düzenle"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraftDeletes((prev) => new Set(prev).add(m.id))
                                  }
                                  className="rounded p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                                  title="Üyeyi Çıkar (Taslak)"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}

                  {members.length === 0 && draftCreates.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                        Henüz üye kaydı yok.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>

      {modalMode?.type === 'create' && (
        <MemberFormModal
          title="Yeni Üye Ekle (Taslak)"
          canEditIsg={false}
          existingCaptainCountExcludingSelf={projectedCaptainCount}
          onClose={() => setModalMode(null)}
          onSave={(vals) => {
            setDraftCreates((prev) => [
              ...prev,
              { ...vals, tempId: `tmp-${Date.now()}-${Math.random().toString(36).slice(2)}` },
            ]);
          }}
        />
      )}

      {modalMode?.type === 'edit-existing' && (
        <MemberFormModal
          title="Üye Bilgilerini Düzenle (Taslak)"
          initial={draftUpdates[modalMode.member.id] ?? modalMode.member}
          canEditIsg={false}
          existingCaptainCountExcludingSelf={
            projectedCaptainCount -
            ((draftUpdates[modalMode.member.id]?.role ?? modalMode.member.role) === 'Takım Kaptanı' ? 1 : 0)
          }
          onClose={() => setModalMode(null)}
          onSave={(vals) => {
            setDraftUpdates((prev) => ({ ...prev, [modalMode.member.id]: vals }));
          }}
        />
      )}

      {modalMode?.type === 'edit-created' && (
        <MemberFormModal
          title="Taslak Üyeyi Düzenle"
          initial={modalMode.draft}
          canEditIsg={false}
          existingCaptainCountExcludingSelf={
            projectedCaptainCount - (modalMode.draft.role === 'Takım Kaptanı' ? 1 : 0)
          }
          onClose={() => setModalMode(null)}
          onSave={(vals) => {
            setDraftCreates((prev) =>
              prev.map((x) => (x.tempId === modalMode.draft.tempId ? { ...vals, tempId: x.tempId } : x)),
            );
          }}
        />
      )}
    </div>
  );
}
