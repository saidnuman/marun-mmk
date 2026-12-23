import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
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
  fetchMyConversations,
  fetchTeamMembersSafe,
  fetchTeamOpenRequest,
  fetchTeams,
  submitTeamChangeRequest,
} from '../lib/api';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  type ChangeRequest,
  type DraftChangePayloadItem,
  type Member,
  type Team,
} from '../types/database';
import { Navbar } from './Navbar';
import { IsgBadge, MemberEmailCell, RoleBadge, TeamStatusBadge } from './StatusBadge';
import { NO_EMAIL_WARNING_TOAST } from '../lib/emailUtils';
import { MemberFormModal, type MemberFormValues } from './MemberFormModal';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { MessagesTab } from './MessagesTab';
import { AdminContactFooter } from './AdminContactFooter';
import { clearDraft, readDraft, writeDraft } from '../lib/draftStorage';

interface DraftMemberCreate extends MemberFormValues {
  tempId: string;
}

interface CaptainPersistedDraft {
  draftName: string;
  draftContactNote: string;
  draftCreates: DraftMemberCreate[];
  draftUpdates: Record<string, MemberFormValues>;
  draftDeletes: string[];
  submissionNote: string;
}

type CaptainTab = 'team' | 'messages';

interface CaptainViewProps {
  allUserTeams?: Team[];
  selectedTeamIdOverride?: string;
  onSelectTeamOverride?: (teamId: string) => void;
  teamRoleBadges?: Record<string, string>;
  onRefreshTeams?: () => Promise<void>;
  totalUnreadOverride?: number;
  realtimeSignalOverride?: number;
  changeRequestSignalOverride?: number;
  onUnreadChangeOverride?: () => void;
}

export function CaptainView({
  allUserTeams,
  selectedTeamIdOverride,
  onSelectTeamOverride,
  teamRoleBadges,
  onRefreshTeams,
  totalUnreadOverride,
  realtimeSignalOverride,
  changeRequestSignalOverride,
  onUnreadChangeOverride,
}: CaptainViewProps = {}) {
  const { profile, realProfile, isPreviewMode, previewTarget, previewData } = useAuth();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<CaptainTab>('team');
  const [internalTeams, setInternalTeams] = useState<Team[]>([]);
  const [internalSelectedTeamId, setInternalSelectedTeamId] = useState<string>('');
  const [members, setMembers] = useState<Member[]>([]);
  const [openRequest, setOpenRequest] = useState<ChangeRequest | null>(null);
  const [totalUnreadMessages, setTotalUnreadMessages] = useState(0);
  const [realtimeSignal, setRealtimeSignal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Draft states (never written directly to DB)
  const [draftName, setDraftName] = useState('');
  const [isEditingTeamName, setIsEditingTeamName] = useState(false);
  const [inlineTeamName, setInlineTeamName] = useState('');
  const [inlineNameError, setInlineNameError] = useState<string | null>(null);
  const [draftContactNote, setDraftContactNote] = useState('');
  const [draftCreates, setDraftCreates] = useState<DraftMemberCreate[]>([]);
  const [draftUpdates, setDraftUpdates] = useState<Record<string, MemberFormValues>>({});
  const [draftDeletes, setDraftDeletes] = useState<Set<string>>(new Set());
  const [draftHydratedTeamId, setDraftHydratedTeamId] = useState<string | null>(null);

  // Modals
  const [modalMode, setModalMode] = useState<
    | null
    | { type: 'create' }
    | { type: 'edit-existing'; member: Member }
    | { type: 'edit-created'; draft: DraftMemberCreate }
  >(null);
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [submissionNote, setSubmissionNote] = useState('');
  const [submitConfirmChecked, setSubmitConfirmChecked] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<
    | null
    | { kind: 'existing'; member: Member }
    | { kind: 'draft'; draft: DraftMemberCreate }
  >(null);

  const captainTeamIds = useMemo(() => new Set(profile?.captain_team_ids ?? []), [profile]);
  const isControlled = Boolean(allUserTeams && onSelectTeamOverride);
  const switcherTeams = isControlled ? allUserTeams! : internalTeams;
  const teams = useMemo(
    () => (isControlled ? allUserTeams!.filter((t) => captainTeamIds.has(t.id)) : internalTeams),
    [isControlled, allUserTeams, captainTeamIds, internalTeams],
  );
  const selectedTeamId = isControlled ? (selectedTeamIdOverride ?? '') : internalSelectedTeamId;
  const setSelectedTeamId = isControlled ? onSelectTeamOverride! : setInternalSelectedTeamId;

  const getDraftStorageKey = useCallback(
    (teamId: string) => (isPreviewMode || !teamId ? undefined : `mmk_captain_draft_${teamId}`),
    [isPreviewMode],
  );

  const refreshUnreadCounts = useCallback(async () => {
    // Kurucu dışındaki Süper Adminler önizleme modunda mesaj kutusuna erişemez
    if (isPreviewMode && !realProfile?.is_founder) {
      setTotalUnreadMessages(0);
      return;
    }
    const previewEmail = isPreviewMode && realProfile?.is_founder ? previewTarget?.email : null;
    if (isPreviewMode && !previewEmail) {
      setTotalUnreadMessages(0);
      return;
    }
    try {
      const convs = await fetchMyConversations(previewEmail);
      const total = convs.reduce((sum, c) => sum + (c.unread_count || 0), 0);
      setTotalUnreadMessages(total);
    } catch {
      // silent
    }
  }, [isPreviewMode, realProfile?.is_founder, previewTarget?.email]);

  const loadTeams = useCallback(async () => {
    if (isControlled) {
      if (onRefreshTeams) await onRefreshTeams();
      return;
    }
    const allAccessible = isPreviewMode && previewData ? previewData.teams : await fetchTeams();
    const captainTeams = allAccessible.filter((t) => captainTeamIds.has(t.id));
    setInternalTeams(captainTeams);
    setInternalSelectedTeamId((prev) => {
      if (prev && captainTeams.some((t) => t.id === prev)) return prev;
      return captainTeams[0]?.id ?? '';
    });
  }, [isControlled, onRefreshTeams, captainTeamIds, isPreviewMode, previewData]);

  const resetDraftFromTeam = useCallback(
    (team: Team | undefined, clearStorage = false) => {
      if (clearStorage && team?.id) {
        clearDraft(getDraftStorageKey(team.id));
      }
      setDraftName(team?.name ?? '');
      setIsEditingTeamName(false);
      setInlineTeamName(team?.name ?? '');
      setInlineNameError(null);
      setDraftContactNote(team?.contact_note ?? '');
      setDraftCreates([]);
      setDraftUpdates({});
      setDraftDeletes(new Set());
      setSubmissionNote('');
    },
    [getDraftStorageKey],
  );

  const hydrateDraftForTeam = useCallback(
    (team: Team | undefined, hasPendingRequest: boolean) => {
      if (!team) {
        resetDraftFromTeam(undefined);
        setDraftHydratedTeamId(null);
        return;
      }
      if (hasPendingRequest) {
        resetDraftFromTeam(team, true);
        setDraftHydratedTeamId(team.id);
        return;
      }
      const saved = readDraft<CaptainPersistedDraft>(getDraftStorageKey(team.id));
      if (saved) {
        setDraftName(saved.draftName ?? team.name);
        setIsEditingTeamName(false);
        setInlineTeamName(saved.draftName ?? team.name);
        setInlineNameError(null);
        setDraftContactNote(saved.draftContactNote ?? team.contact_note ?? '');
        setDraftCreates(Array.isArray(saved.draftCreates) ? saved.draftCreates : []);
        setDraftUpdates(saved.draftUpdates && typeof saved.draftUpdates === 'object' ? saved.draftUpdates : {});
        setDraftDeletes(new Set(Array.isArray(saved.draftDeletes) ? saved.draftDeletes : []));
        setSubmissionNote(saved.submissionNote ?? '');
      } else {
        resetDraftFromTeam(team);
      }
      setDraftHydratedTeamId(team.id);
    },
    [getDraftStorageKey, resetDraftFromTeam],
  );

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
          hydrateDraftForTeam(teamObj, Boolean(pendingReq));
          setError(null);
        } else {
          const [memberList, pendingReq] = await Promise.all([
            fetchTeamMembersSafe(teamId),
            fetchTeamOpenRequest(teamId),
          ]);
          setMembers(memberList);
          setOpenRequest(pendingReq);
          hydrateDraftForTeam(teamObj, Boolean(pendingReq));
          setError(null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Takım verileri yüklenemedi.');
      } finally {
        setLoading(false);
      }
    },
    [hydrateDraftForTeam, isPreviewMode, previewData],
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

  const hasParentRealtime = onUnreadChangeOverride !== undefined;
  const effectiveUnreadMessages = hasParentRealtime ? (totalUnreadOverride ?? 0) : totalUnreadMessages;
  const effectiveRealtimeSignal = hasParentRealtime ? (realtimeSignalOverride ?? 0) : realtimeSignal;
  const effectiveOnUnreadChange = hasParentRealtime ? onUnreadChangeOverride! : refreshUnreadCounts;

  useEffect(() => {
    if (hasParentRealtime && changeRequestSignalOverride && selectedTeamId && currentTeam) {
      void loadTeamData(selectedTeamId, currentTeam);
    }
  }, [hasParentRealtime, changeRequestSignalOverride, selectedTeamId, currentTeam, loadTeamData]);

  // Tek hafif Realtime kanalı: yalnızca üst bileşenden (HybridUserView) sağlanmadıysa açılır
  useEffect(() => {
    if (hasParentRealtime || !selectedTeamId || isPreviewMode) return;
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
        { event: '*', schema: 'public', table: 'messages' },
        () => {
          setRealtimeSignal((n) => n + 1);
          void refreshUnreadCounts();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'conversations' },
        () => {
          setRealtimeSignal((n) => n + 1);
          void refreshUnreadCounts();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [hasParentRealtime, selectedTeamId, currentTeam, loadTeamData, loadTeams, refreshUnreadCounts, isPreviewMode]);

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
      draftName.trim() !== currentTeam.name.trim() ||
      draftContactNote.trim() !== (currentTeam.contact_note ?? '').trim()
    );
  }, [currentTeam, draftName, draftContactNote]);

  // Persist captain draft in sessionStorage so tab sleep/backgrounding never loses edits
  useEffect(() => {
    if (!currentTeam || isLocked || isPreviewMode || draftHydratedTeamId !== currentTeam.id) return;
    const key = getDraftStorageKey(currentTeam.id);
    if (!key) return;
    const hasAnyChange =
      teamInfoChanged ||
      draftCreates.length > 0 ||
      Object.keys(draftUpdates).length > 0 ||
      draftDeletes.size > 0 ||
      submissionNote.trim().length > 0;
    if (hasAnyChange) {
      writeDraft<CaptainPersistedDraft>(key, {
        draftName,
        draftContactNote,
        draftCreates,
        draftUpdates,
        draftDeletes: Array.from(draftDeletes),
        submissionNote,
      });
    } else {
      clearDraft(key);
    }
  }, [
    currentTeam,
    isLocked,
    isPreviewMode,
    draftHydratedTeamId,
    getDraftStorageKey,
    teamInfoChanged,
    draftName,
    draftContactNote,
    draftCreates,
    draftUpdates,
    draftDeletes,
    submissionNote,
  ]);

  const draftSummaryLines = useMemo(() => {
    if (!currentTeam) return [];
    const lines: string[] = [];
    if (draftName.trim() !== currentTeam.name.trim()) {
      lines.push(`Takım Adı: ${currentTeam.name} → ${draftName.trim()}`);
    }
    if (draftContactNote.trim() !== (currentTeam.contact_note ?? '').trim()) {
      lines.push('İletişim / Durum Notu güncellendi');
    }
    for (const c of draftCreates) {
      lines.push(`+ Yeni Üye: ${c.full_name} (${c.role})`);
    }
    for (const [id, vals] of Object.entries(draftUpdates)) {
      if (draftDeletes.has(id)) continue;
      const orig = members.find((m) => m.id === id);
      lines.push(`✎ Üye Güncelleme: ${orig?.full_name ?? vals.full_name}`);
    }
    for (const id of draftDeletes) {
      const orig = members.find((m) => m.id === id);
      lines.push(`− Üye Çıkarma: ${orig?.full_name ?? id}`);
    }
    return lines;
  }, [currentTeam, draftName, draftContactNote, draftCreates, draftUpdates, draftDeletes, members]);

  const startInlineTeamNameEdit = () => {
    if (isLocked || !currentTeam) return;
    setInlineTeamName(draftName || currentTeam.name);
    setInlineNameError(null);
    setIsEditingTeamName(true);
  };

  const confirmInlineTeamNameEdit = () => {
    const cleaned = inlineTeamName.trim();
    if (!cleaned) {
      setInlineNameError('Takım adı boş bırakılamaz.');
      return;
    }
    setDraftName(cleaned);
    setInlineNameError(null);
    setIsEditingTeamName(false);
  };

  const cancelInlineTeamNameEdit = () => {
    setInlineTeamName(draftName || currentTeam?.name || '');
    setInlineNameError(null);
    setIsEditingTeamName(false);
  };

  const totalDraftChanges = useMemo(() => {
    let n = teamInfoChanged ? 1 : 0;
    n += draftCreates.length;
    n += Object.keys(draftUpdates).filter((id) => !draftDeletes.has(id)).length;
    n += draftDeletes.size;
    return n;
  }, [teamInfoChanged, draftCreates.length, draftUpdates, draftDeletes]);

  const handleSubmitForApproval = async () => {
    if (!currentTeam || isLocked || totalDraftChanges === 0) return;

    if (!draftName.trim()) {
      const msg = 'Takım adı boş bırakılamaz.';
      setError(msg);
      showToast(msg, 'error');
      return;
    }

    if (isPreviewMode) {
      setSubmitModalOpen(false);
      setSubmitConfirmChecked(false);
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
          name: draftName.trim(),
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
          secondary_email: vals.secondary_email ?? '',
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
          secondary_email: c.secondary_email ?? '',
          student_no: c.student_no,
          department: c.department,
        },
      });
    }

    const hasMemberWithoutEmail = payloadItems.some(
      (item) =>
        item.entity_type === 'member' &&
        (item.action_type === 'create' || item.action_type === 'update') &&
        !String(item.after_data?.email ?? '').trim() &&
        !String(item.after_data?.secondary_email ?? '').trim(),
    );

    try {
      setSubmitting(true);
      setError(null);
      const res = await submitTeamChangeRequest(currentTeam.id, payloadItems, submissionNote);
      clearDraft(getDraftStorageKey(currentTeam.id));
      setSubmitModalOpen(false);
      setSubmitConfirmChecked(false);
      setSubmissionNote('');
      showToast(
        `Değişiklikleriniz ${res.primary_super_admin_name} onayına gönderildi.`,
        'success',
      );
      if (hasMemberWithoutEmail) {
        showToast(NO_EMAIL_WARNING_TOAST, 'warning');
      }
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
        teamsForSwitcher={switcherTeams}
        selectedTeamId={selectedTeamId}
        onSelectTeam={(id) => {
          setSelectedTeamId(id);
        }}
        teamRoleBadges={teamRoleBadges}
        activeRoleOverride="captain"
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
              {effectiveUnreadMessages > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1.5 text-[11px] font-bold text-white">
                  {effectiveUnreadMessages}
                </span>
              )}
            </button>
          </nav>
        </div>

        {activeTab === 'messages' ? (
          <MessagesTab
            realtimeSignal={effectiveRealtimeSignal}
            onUnreadChange={effectiveOnUnreadChange}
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
                  <div className="min-w-0">
                    {isEditingTeamName && !isLocked ? (
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="text"
                            autoFocus
                            value={inlineTeamName}
                            onChange={(e) => {
                              setInlineTeamName(e.target.value);
                              if (inlineNameError) setInlineNameError(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                confirmInlineTeamNameEdit();
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                cancelInlineTeamNameEdit();
                              }
                            }}
                            placeholder="Takım adı..."
                            aria-label="Takım adını düzenle"
                            className={`rounded-lg border bg-white px-2.5 py-1 text-base font-bold text-slate-900 focus:outline-none focus:ring-1 dark:bg-slate-950 dark:text-white ${
                              inlineNameError
                                ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500'
                                : 'border-sky-400 focus:border-sky-500 focus:ring-sky-500 dark:border-sky-600'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={confirmInlineTeamNameEdit}
                            title="Onayla"
                            aria-label="Takım adını onayla"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                          >
                            <Check className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={cancelInlineTeamNameEdit}
                            title="Vazgeç"
                            aria-label="Düzenlemeden vazgeç"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            <X className="h-4 w-4" />
                          </button>
                          <TeamStatusBadge status={currentTeam.status} />
                        </div>
                        {inlineNameError && (
                          <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                            {inlineNameError}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                          {draftName || currentTeam.name}
                        </h1>
                        {!isLocked && (
                          <button
                            type="button"
                            onClick={startInlineTeamNameEdit}
                            title="Takım adını düzenle"
                            aria-label="Takım adını düzenle"
                            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {draftName.trim() !== currentTeam.name.trim() && (
                          <span
                            title={`Eski ad: ${currentTeam.name}`}
                            className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300"
                          >
                            Taslak
                            {!isLocked && (
                              <button
                                type="button"
                                onClick={() => setDraftName(currentTeam.name)}
                                title={`Eski ada geri dön (${currentTeam.name})`}
                                className="ml-0.5 rounded hover:text-amber-950 dark:hover:text-white cursor-pointer"
                              >
                                <RotateCcw className="h-2.5 w-2.5" />
                              </button>
                            )}
                          </span>
                        )}
                        <TeamStatusBadge status={currentTeam.status} />
                      </div>
                    )}
                    {currentTeam.category && (
                      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{currentTeam.category}</p>
                    )}
                  </div>

                  {!isLocked && (
                    <div className="flex flex-wrap items-center gap-2">
                      {totalDraftChanges > 0 && (
                        <button
                          type="button"
                          onClick={() => resetDraftFromTeam(currentTeam, true)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Taslağı Sıfırla
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={totalDraftChanges === 0 || submitting || !draftName.trim()}
                        onClick={() => {
                          setSubmitConfirmChecked(false);
                          setSubmitModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {`Kaydet ve Onaya Gönder${totalDraftChanges > 0 ? ` (${totalDraftChanges})` : ''}`}
                      </button>
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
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
                          <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                            <MemberEmailCell email={c.email} secondaryEmail={c.secondary_email} />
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
                            <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                              <MemberEmailCell email={display.email} secondaryEmail={display.secondary_email} />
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

              {draftSummaryLines.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="text-[11px] font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                    Değişiklik Özeti
                  </div>
                  <ul className="max-h-32 overflow-y-auto space-y-1 text-xs text-slate-700 dark:text-slate-300">
                    {draftSummaryLines.map((line, idx) => (
                      <li key={idx} className="truncate">
                        • {line}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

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

              <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={submitConfirmChecked}
                  onChange={(e) => setSubmitConfirmChecked(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                />
                <span>
                  Yukarıdaki değişiklik özetini kontrol ettim ve Süper Admin onayına göndermek istiyorum.
                </span>
              </label>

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
                  disabled={submitting || !submitConfirmChecked}
                  onClick={() => void handleSubmitForApproval()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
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
          draftKey={!isPreviewMode && currentTeam ? `mmk_member_form_cap_create_${currentTeam.id}` : undefined}
          onClose={() => setModalMode(null)}
          onSave={(vals) => {
            setDraftCreates((prev) => [
              ...prev,
              { ...vals, tempId: `tmp-${Date.now()}-${Math.random().toString(36).slice(2)}` },
            ]);
            if (!vals.email.trim()) {
              showToast(NO_EMAIL_WARNING_TOAST, 'warning');
            }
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
          draftKey={!isPreviewMode ? `mmk_member_form_cap_edit_${modalMode.member.id}` : undefined}
          onClose={() => setModalMode(null)}
          onSave={(vals) => {
            setDraftUpdates((prev) => ({ ...prev, [modalMode.member.id]: vals }));
            if (!vals.email.trim()) {
              showToast(NO_EMAIL_WARNING_TOAST, 'warning');
            }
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
          draftKey={!isPreviewMode ? `mmk_member_form_cap_draft_${modalMode.draft.tempId}` : undefined}
          onClose={() => setModalMode(null)}
          onSave={(vals) => {
            setDraftCreates((prev) =>
              prev.map((x) => (x.tempId === modalMode.draft.tempId ? { ...vals, tempId: x.tempId } : x)),
            );
            if (!vals.email.trim()) {
              showToast(NO_EMAIL_WARNING_TOAST, 'warning');
            }
          }}
        />
      )}
    </div>
  );
}
