import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Clock,
  ExternalLink,
  MessageSquare,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  PREVIEW_SIMULATED_TOAST,
  fetchTeamMembersSafe,
  fetchTeamOpenRequest,
  fetchTeams,
  fetchUnreadMessageCounts,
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
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { MessagesTab } from './MessagesTab';
import { AdminContactFooter } from './AdminContactFooter';

interface DraftMemberCreate extends MemberFormValues {
  tempId: string;
}

type CaptainTab = 'team' | 'messages';

export function CaptainView() {
  const { profile, isPreviewMode, previewData } = useAuth();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<CaptainTab>('team');
  const [teams, setTeams] = useState<Team[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [members, setMembers] = useState<Member[]>([]);
  const [openRequest, setOpenRequest] = useState<ChangeRequest | null>(null);
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Draft states (never written directly to DB)
  const [draftStatus, setDraftStatus] = useState<TeamStatus>('Aktif');
  const [draftContactNote, setDraftContactNote] = useState('');
  const [draftCreates, setDraftCreates] = useState<DraftMemberCreate[]>([]);
  const [draftUpdates, setDraftUpdates] = useState<Record<string, MemberFormValues>>({});
  const [draftDeletes, setDraftDeletes] = useState<Set<string>>(new Set());

  // Modals
  const [modalMode, setModalMode] = useState<
    | null
    | { type: 'create' }
    | { type: 'edit-existing'; member: Member }
    | { type: 'edit-created'; draft: DraftMemberCreate }
  >(null);
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [submissionNote, setSubmissionNote] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<
    | null
    | { kind: 'existing'; member: Member }
    | { kind: 'draft'; draft: DraftMemberCreate }
  >(null);

  const captainTeamIds = useMemo(() => new Set(profile?.captain_team_ids ?? []), [profile]);

  const refreshUnreadCounts = useCallback(async () => {
    try {
      const counts = await fetchUnreadMessageCounts('captain');
      if (isPreviewMode) {
        const filtered: Record<string, number> = {};
        for (const [tid, count] of Object.entries(counts)) {
          if (captainTeamIds.has(tid)) {
            filtered[tid] = count;
          }
        }
        setUnreadCounts(filtered);
      } else {
        setUnreadCounts(counts);
      }
    } catch {
      // silent
    }
  }, [isPreviewMode, captainTeamIds]);

  const totalUnreadMessages = useMemo(
    () => Object.values(unreadCounts).reduce((sum, n) => sum + n, 0),
    [unreadCounts],
  );

  const loadTeams = useCallback(async () => {
    const allAccessible = isPreviewMode && previewData ? previewData.teams : await fetchTeams();
    const captainTeams = allAccessible.filter((t) => captainTeamIds.has(t.id));
    setTeams(captainTeams);
    setSelectedTeamId((prev) => {
      if (prev && captainTeams.some((t) => t.id === prev)) return prev;
      return captainTeams[0]?.id ?? '';
    });
  }, [captainTeamIds, isPreviewMode, previewData]);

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
        if (isPreviewMode && previewData) {
          const teamMembers = previewData.members
            .filter((m) => m.team_id === teamId)
            .sort((a, b) => {
              if (a.role === 'Takım Kaptanı' && b.role !== 'Takım Kaptanı') return -1;
              if (a.role !== 'Takım Kaptanı' && b.role === 'Takım Kaptanı') return 1;
              return a.full_name.localeCompare(b.full_name, 'tr');
            });
          const pendingReq = await fetchTeamOpenRequest(teamId);
          setMembers(teamMembers);
          setOpenRequest(pendingReq);
          resetDraftFromTeam(teamObj);
          setError(null);
        } else {
          const [memberList, pendingReq] = await Promise.all([
            fetchTeamMembersSafe(teamId),
            fetchTeamOpenRequest(teamId),
          ]);
          setMembers(memberList);
          setOpenRequest(pendingReq);
          resetDraftFromTeam(teamObj);
          setError(null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Takım verileri yüklenemedi.');
      } finally {
        setLoading(false);
      }
    },
    [resetDraftFromTeam, isPreviewMode, previewData],
  );

  useEffect(() => {
    void loadTeams().catch((err) => {
      setError(err instanceof Error ? err.message : 'Takımlar yüklenemedi.');
      setLoading(false);
    });
    void refreshUnreadCounts();
  }, [loadTeams, refreshUnreadCounts]);

  const currentTeam = useMemo(
    () => teams.find((t) => t.id === selectedTeamId),
    [teams, selectedTeamId],
  );

  useEffect(() => {
    if (selectedTeamId && currentTeam) {
      void loadTeamData(selectedTeamId, currentTeam);
    }
  }, [selectedTeamId, currentTeam, loadTeamData]);

  // Realtime listener: change_requests + team_messages unread badge
  useEffect(() => {
    if (!selectedTeamId || isPreviewMode) return;
    const channel = supabase
      .channel(`captain-realtime-${selectedTeamId}`)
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
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'team_messages',
        },
        () => {
          void refreshUnreadCounts();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [selectedTeamId, currentTeam, loadTeamData, loadTeams, refreshUnreadCounts]);

  const isLocked = Boolean(openRequest);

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

    if (isPreviewMode) {
      setSubmitModalOpen(false);
      setSubmissionNote('');
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      return;
    }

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
      const res = await submitTeamChangeRequest(currentTeam.id, payloadItems, submissionNote);
      setSubmitModalOpen(false);
      setSubmissionNote('');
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
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950">
      <Navbar
        teamsForSwitcher={teams}
        selectedTeamId={selectedTeamId}
        onSelectTeam={(id) => {
          setSelectedTeamId(id);
        }}
      />

      <main className="flex-1 w-full mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-5">
        {/* Kaptan Sekme Çubuğu */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
          <nav className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('team')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'team'
                  ? 'bg-slate-900 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Users className="h-4 w-4" />
              Takım Yönetimi
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('messages')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'messages'
                  ? 'bg-slate-900 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <MessageSquare className="h-4 w-4" />
              Mesajlar
              {totalUnreadMessages > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1.5 text-[11px] font-bold text-white">
                  {totalUnreadMessages}
                </span>
              )}
            </button>
          </nav>
        </div>

        {activeTab === 'messages' ? (
          <MessagesTab
            teams={teams}
            viewerRole="captain"
            unreadCounts={unreadCounts}
            onUnreadChange={refreshUnreadCounts}
            initialTeamId={selectedTeamId}
          />
        ) : (
          <div className="space-y-6">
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
                        onClick={() => setSubmitModalOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {`Kaydet ve Onaya Gönder${totalDraftChanges > 0 ? ` (${totalDraftChanges})` : ''}`}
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
                                  className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                                  title="Düzenle"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget({ kind: 'draft', draft: c })}
                                  className="rounded p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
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
                                    className="text-xs font-medium text-sky-600 hover:underline dark:text-sky-400 cursor-pointer"
                                  >
                                    Geri Al
                                  </button>
                                ) : (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => setModalMode({ type: 'edit-existing', member: m })}
                                      className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                                      title="Düzenle"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setDeleteTarget({ kind: 'existing', member: m })}
                                      className="rounded p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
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
          </div>
        )}
      </main>

      <AdminContactFooter />

      {/* Onaya Gönderme + Opsiyonel Açıklama Notu Modalı */}
      {submitModalOpen && currentTeam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Send className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Değişiklikleri Onaya Gönder
                </h2>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setSubmitModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-900 dark:text-white">{currentTeam.name}</span> takımı
                için hazırlanan <span className="font-semibold">{totalDraftChanges} değişiklik</span> Süper Admin
                onayına gönderilecektir. Talep sonuçlanana kadar bu takımda yeni düzenleme yapılamaz.
              </p>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Süper Admin&apos;e not ekle (isteğe bağlı)
                </label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={submissionNote}
                  onChange={(e) => setSubmissionNote(e.target.value)}
                  placeholder="Değişiklik sebebi veya belirtmek istediğiniz bir sorun..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <div className="mt-1 text-right text-[11px] text-slate-400">
                  {submissionNote.length}/500
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setSubmitModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmitForApproval()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  {submitting ? 'Gönderiliyor...' : 'Onaya Gönder'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Çift Adımlı Silme Doğrulama Modalı (Kaptan Taslak Üye Çıkarma) */}
      {deleteTarget?.kind === 'existing' && (
        <ConfirmDeleteModal
          title="Üyeyi Takımdan Çıkar (Taslak)"
          description={`${deleteTarget.member.full_name} adlı üyeyi ${currentTeam?.name ?? 'takımdan'} çıkarma talebine eklemek istediğinize emin misiniz?\n\nSüper Admin onayladığında üye Eski Üyeler arşivine aktarılacak ve bu takıma erişimi kapatılacaktır.`}
          confirmLabel="Çıkarma Talebine Ekle"
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => {
            setDraftDeletes((prev) => new Set(prev).add(deleteTarget.member.id));
          }}
        />
      )}

      {deleteTarget?.kind === 'draft' && (
        <ConfirmDeleteModal
          title="Taslak Üyeyi Kaldır"
          description={`Henüz gönderilmemiş "${deleteTarget.draft.full_name}" adlı taslak üye eklemesini iptal etmek istediğinize emin misiniz?`}
          confirmLabel="Taslağı Kaldır"
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => {
            setDraftCreates((prev) => prev.filter((x) => x.tempId !== deleteTarget.draft.tempId));
          }}
        />
      )}

      {modalMode?.type === 'create' && (
        <MemberFormModal
          title="Yeni Üye Ekle (Taslak)"
          canEditIsg={false}
          canEditTcNo={false}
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
          canEditTcNo={false}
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
          canEditTcNo={false}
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
