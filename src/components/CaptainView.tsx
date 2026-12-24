import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  AlertTitle,
  Badge,
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  IconButton,
  Link,
  Paper,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import GroupOutlinedIcon from '@mui/icons-material/GroupOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import ReplayIcon from '@mui/icons-material/Replay';
import SendIcon from '@mui/icons-material/Send';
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
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', bgcolor: 'background.default' }}>
      <Navbar
        teamsForSwitcher={switcherTeams}
        selectedTeamId={selectedTeamId}
        onSelectTeam={(id) => setSelectedTeamId(id)}
        teamRoleBadges={teamRoleBadges}
        activeRoleOverride="captain"
      />

      <Box
        component="main"
        sx={{ flex: 1, width: '100%', maxWidth: 1280, mx: 'auto', px: { xs: 2, sm: 3 }, py: 3 }}
      >
        <Stack spacing={2.5}>
          <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
            <Tabs
              value={activeTab}
              onChange={(_, val: CaptainTab) => setActiveTab(val)}
              variant="scrollable"
              scrollButtons="auto"
            >
              <Tab
                value="team"
                icon={<GroupOutlinedIcon fontSize="small" />}
                iconPosition="start"
                label="Takım Yönetimi"
              />
              <Tab
                value="messages"
                icon={
                  <Badge badgeContent={effectiveUnreadMessages} color="error" max={99}>
                    <ForumOutlinedIcon fontSize="small" />
                  </Badge>
                }
                iconPosition="start"
                label="Mesajlar"
              />
            </Tabs>
          </Box>

          {activeTab === 'messages' ? (
            <MessagesTab
              realtimeSignal={effectiveRealtimeSignal}
              onUnreadChange={effectiveOnUnreadChange}
            />
          ) : (
            <Stack spacing={2.5}>
              {error && <Alert severity="error">{error}</Alert>}

              {isLocked && (
                <Alert severity="warning" variant="outlined" icon={<AccessTimeIcon fontSize="small" />}>
                  <AlertTitle sx={{ fontWeight: 700, fontSize: '0.88rem' }}>
                    Önceki talebiniz onay bekliyor
                  </AlertTitle>
                  <Typography variant="caption">
                    Gönderilen değişiklik talebi Süper Admin tarafından sonuçlandırılana kadar bu takımda yeni düzenleme
                    yapılamaz.
                  </Typography>
                </Alert>
              )}

              {currentTeam && (
                <Paper sx={{ p: 2.5 }}>
                  <Stack spacing={2}>
                    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 2 }}>
                      <Box sx={{ minWidth: 0 }}>
                        {isEditingTeamName && !isLocked ? (
                          <Stack spacing={0.5}>
                            <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                              <TextField
                                autoFocus
                                size="small"
                                error={Boolean(inlineNameError)}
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
                                slotProps={{ htmlInput: { 'aria-label': 'Takım adını düzenle' } }}
                              />
                              <Tooltip title="Onayla">
                                <IconButton
                                  size="small"
                                  color="success"
                                  onClick={confirmInlineTeamNameEdit}
                                  aria-label="Takım adını onayla"
                                  sx={{ border: 1, borderColor: 'success.main' }}
                                >
                                  <CheckIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                              <Tooltip title="Vazgeç">
                                <IconButton
                                  size="small"
                                  onClick={cancelInlineTeamNameEdit}
                                  aria-label="Düzenlemeden vazgeç"
                                  sx={{ border: 1, borderColor: 'divider' }}
                                >
                                  <CloseIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                              <TeamStatusBadge status={currentTeam.status} />
                            </Stack>
                            {inlineNameError && (
                              <Typography variant="caption" color="error">
                                {inlineNameError}
                              </Typography>
                            )}
                          </Stack>
                        ) : (
                          <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                            <Typography variant="h6">{draftName || currentTeam.name}</Typography>
                            {!isLocked && (
                              <Tooltip title="Takım adını düzenle">
                                <IconButton
                                  size="small"
                                  onClick={startInlineTeamNameEdit}
                                  aria-label="Takım adını düzenle"
                                >
                                  <EditOutlinedIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            )}
                            {draftName.trim() !== currentTeam.name.trim() && (
                              <Chip
                                label="Taslak"
                                color="warning"
                                variant="outlined"
                                size="small"
                                onDelete={!isLocked ? () => setDraftName(currentTeam.name) : undefined}
                                deleteIcon={
                                  <Tooltip title={`Eski ada geri dön (${currentTeam.name})`}>
                                    <ReplayIcon fontSize="small" />
                                  </Tooltip>
                                }
                              />
                            )}
                            <TeamStatusBadge status={currentTeam.status} />
                          </Stack>
                        )}
                        {currentTeam.category && (
                          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                            {currentTeam.category}
                          </Typography>
                        )}
                      </Box>

                      {!isLocked && (
                        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                          {totalDraftChanges > 0 && (
                            <Button
                              variant="outlined"
                              color="inherit"
                              size="small"
                              startIcon={<ReplayIcon fontSize="small" />}
                              onClick={() => resetDraftFromTeam(currentTeam, true)}
                              sx={{ borderColor: 'divider' }}
                            >
                              Taslağı Sıfırla
                            </Button>
                          )}
                          <Button
                            variant="contained"
                            size="small"
                            disabled={totalDraftChanges === 0 || submitting || !draftName.trim()}
                            startIcon={<SendIcon fontSize="small" />}
                            onClick={() => {
                              setSubmitConfirmChecked(false);
                              setSubmitModalOpen(true);
                            }}
                          >
                            {`Kaydet ve Onaya Gönder${totalDraftChanges > 0 ? ` (${totalDraftChanges})` : ''}`}
                          </Button>
                        </Stack>
                      )}
                    </Stack>

                    <Divider />

                    <TextField
                      label="İletişim / Durum Notu (Taslak)"
                      fullWidth
                      disabled={isLocked}
                      value={draftContactNote}
                      onChange={(e) => setDraftContactNote(e.target.value)}
                      placeholder="Takım irtibat veya durum notu..."
                    />
                  </Stack>
                </Paper>
              )}

              <TableContainer component={Paper}>
                <Stack
                  direction="row"
                  sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, px: 2.5, py: 1.75, borderBottom: 1, borderColor: 'divider' }}
                >
                  <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                    <GroupOutlinedIcon fontSize="small" color="action" />
                    <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                      Üye Listesi ({members.length - draftDeletes.size + draftCreates.length})
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      • İSG alanları yalnızca okunabilir
                    </Typography>
                  </Stack>

                  {!isLocked && (
                    <Button
                      variant="outlined"
                      size="small"
                      startIcon={<AddIcon fontSize="small" />}
                      onClick={() => setModalMode({ type: 'create' })}
                    >
                      Üye Ekle (Taslak)
                    </Button>
                  )}
                </Stack>

                {loading ? (
                  <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', py: 5 }}>
                    Yükleniyor...
                  </Typography>
                ) : (
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Ad-Soyad</TableCell>
                        <TableCell>Görev</TableCell>
                        <TableCell>Telefon</TableCell>
                        <TableCell>E-posta</TableCell>
                        <TableCell>Öğrenci No / Bölüm</TableCell>
                        <TableCell>İSG (Salt Okunur)</TableCell>
                        {!isLocked && <TableCell align="right">İşlem</TableCell>}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {draftCreates.map((c) => (
                        <TableRow
                          key={c.tempId}
                          sx={{ bgcolor: (theme) => alpha(theme.palette.success.main, 0.08) }}
                        >
                          <TableCell sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                              <span>{c.full_name}</span>
                              <Chip label="+ Eklenecek" color="success" size="small" variant="outlined" sx={{ height: 20 }} />
                            </Stack>
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>
                            <RoleBadge role={c.role} />
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                            <Typography variant="caption">{c.phone || '—'}</Typography>
                          </TableCell>
                          <TableCell>
                            <MemberEmailCell email={c.email} secondaryEmail={c.secondary_email} />
                          </TableCell>
                          <TableCell>
                            <Typography variant="caption" sx={{ display: 'block', fontVariantNumeric: 'tabular-nums' }}>
                              {c.student_no || '—'}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {c.department || ''}
                            </Typography>
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>
                            <IsgBadge status={false} />
                          </TableCell>
                          {!isLocked && (
                            <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                              <Tooltip title="Düzenle">
                                <IconButton
                                  size="small"
                                  onClick={() => setModalMode({ type: 'edit-created', draft: c })}
                                >
                                  <EditOutlinedIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                              <Tooltip title="Taslak Eklemeden Vazgeç">
                                <IconButton
                                  size="small"
                                  color="error"
                                  onClick={() => setDeleteTarget({ kind: 'draft', draft: c })}
                                >
                                  <DeleteOutlineIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            </TableCell>
                          )}
                        </TableRow>
                      ))}

                      {members.map((m) => {
                        const isDeleted = draftDeletes.has(m.id);
                        const updated = draftUpdates[m.id];
                        const display = updated ?? m;

                        return (
                          <TableRow
                            key={m.id}
                            hover={!isDeleted}
                            sx={{
                              ...(isDeleted
                                ? {
                                    bgcolor: (theme) => alpha(theme.palette.error.main, 0.07),
                                    opacity: 0.65,
                                    textDecoration: 'line-through',
                                  }
                                : updated
                                  ? { bgcolor: (theme) => alpha(theme.palette.warning.main, 0.08) }
                                  : {}),
                            }}
                          >
                            <TableCell sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                                <span>{display.full_name}</span>
                                {isDeleted && (
                                  <Chip
                                    label="- Silinecek"
                                    color="error"
                                    size="small"
                                    variant="outlined"
                                    sx={{ height: 20, textDecoration: 'none' }}
                                  />
                                )}
                                {!isDeleted && updated && (
                                  <Chip
                                    label="Düzenlendi"
                                    color="warning"
                                    size="small"
                                    variant="outlined"
                                    sx={{ height: 20 }}
                                  />
                                )}
                              </Stack>
                            </TableCell>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>
                              <RoleBadge role={display.role} />
                            </TableCell>
                            <TableCell sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                              <Typography variant="caption">{display.phone || '—'}</Typography>
                            </TableCell>
                            <TableCell>
                              <MemberEmailCell email={display.email} secondaryEmail={display.secondary_email} />
                            </TableCell>
                            <TableCell>
                              <Typography variant="caption" sx={{ display: 'block', fontVariantNumeric: 'tabular-nums' }}>
                                {display.student_no || '—'}
                              </Typography>
                              <Typography variant="caption" color="text.secondary">
                                {display.department || ''}
                              </Typography>
                            </TableCell>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>
                              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                                <IsgBadge status={m.isg_status} />
                                {m.isg_form_link && (
                                  <Link
                                    href={m.isg_form_link}
                                    target="_blank"
                                    rel="noreferrer"
                                    underline="hover"
                                    variant="caption"
                                    sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}
                                  >
                                    Form <OpenInNewIcon sx={{ fontSize: 13 }} />
                                  </Link>
                                )}
                              </Stack>
                            </TableCell>
                            {!isLocked && (
                              <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                {isDeleted ? (
                                  <Button
                                    size="small"
                                    variant="text"
                                    onClick={() =>
                                      setDraftDeletes((prev) => {
                                        const next = new Set(prev);
                                        next.delete(m.id);
                                        return next;
                                      })
                                    }
                                  >
                                    Geri Al
                                  </Button>
                                ) : (
                                  <>
                                    <Tooltip title="Düzenle">
                                      <IconButton
                                        size="small"
                                        onClick={() => setModalMode({ type: 'edit-existing', member: m })}
                                      >
                                        <EditOutlinedIcon fontSize="small" />
                                      </IconButton>
                                    </Tooltip>
                                    <Tooltip title="Üyeyi Çıkar (Taslak)">
                                      <IconButton
                                        size="small"
                                        color="error"
                                        onClick={() => setDeleteTarget({ kind: 'existing', member: m })}
                                      >
                                        <DeleteOutlineIcon fontSize="small" />
                                      </IconButton>
                                    </Tooltip>
                                  </>
                                )}
                              </TableCell>
                            )}
                          </TableRow>
                        );
                      })}

                      {members.length === 0 && draftCreates.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={7} align="center" sx={{ py: 5 }}>
                            <Typography variant="body2" color="text.secondary">
                              Henüz üye kaydı yok.
                            </Typography>
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                )}
              </TableContainer>
            </Stack>
          )}
        </Stack>
      </Box>

      <AdminContactFooter />

      {/* Onaya Gönderme + Opsiyonel Açıklama Notu Modalı */}
      <Dialog
        open={Boolean(submitModalOpen && currentTeam)}
        onClose={() => {
          if (!submitting) setSubmitModalOpen(false);
        }}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <SendIcon color="primary" fontSize="small" />
            <span>Değişiklikleri Onaya Gönder</span>
          </Stack>
          <IconButton
            size="small"
            disabled={submitting}
            onClick={() => setSubmitModalOpen(false)}
            aria-label="Kapat"
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>

        <DialogContent sx={{ pt: 2.5 }}>
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">
              <Box component="strong" sx={{ color: 'text.primary' }}>
                {currentTeam?.name}
              </Box>{' '}
              takımı için hazırlanan <strong>{totalDraftChanges} değişiklik</strong> Süper Admin onayına
              gönderilecektir. Talep sonuçlanana kadar bu takımda yeni düzenleme yapılamaz.
            </Typography>

            {draftSummaryLines.length > 0 && (
              <Paper sx={{ p: 1.5, bgcolor: 'background.default' }}>
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ fontWeight: 700, display: 'block', mb: 0.75, textTransform: 'uppercase' }}
                >
                  Değişiklik Özeti
                </Typography>
                <Stack spacing={0.4} sx={{ maxHeight: 130, overflowY: 'auto' }}>
                  {draftSummaryLines.map((line, idx) => (
                    <Typography key={idx} variant="caption" noWrap>
                      • {line}
                    </Typography>
                  ))}
                </Stack>
              </Paper>
            )}

            <TextField
              label="Süper Admin'e not ekle (isteğe bağlı)"
              multiline
              rows={3}
              fullWidth
              value={submissionNote}
              onChange={(e) => setSubmissionNote(e.target.value)}
              placeholder="Değişiklik sebebi veya belirtmek istediğiniz bir sorun..."
              helperText={`${submissionNote.length}/500`}
              slotProps={{
                htmlInput: { maxLength: 500 },
                formHelperText: { sx: { textAlign: 'right' } },
              }}
            />

            <Paper sx={{ px: 1.5, py: 0.75, bgcolor: 'background.default' }}>
              <FormControlLabel
                control={
                  <Checkbox
                    size="small"
                    checked={submitConfirmChecked}
                    onChange={(e) => setSubmitConfirmChecked(e.target.checked)}
                  />
                }
                label={
                  <Typography variant="caption">
                    Yukarıdaki değişiklik özetini kontrol ettim ve Süper Admin onayına göndermek istiyorum.
                  </Typography>
                }
                sx={{ m: 0 }}
              />
            </Paper>
          </Stack>
        </DialogContent>

        <DialogActions>
          <Button
            variant="outlined"
            color="inherit"
            disabled={submitting}
            onClick={() => setSubmitModalOpen(false)}
          >
            Vazgeç
          </Button>
          <Button
            variant="contained"
            disabled={submitting || !submitConfirmChecked}
            startIcon={<SendIcon fontSize="small" />}
            onClick={() => void handleSubmitForApproval()}
          >
            {submitting ? 'Gönderiliyor...' : 'Onaya Gönder'}
          </Button>
        </DialogActions>
      </Dialog>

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
    </Box>
  );
}
