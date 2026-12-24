import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Box,
  Button,
  Chip,
  Divider,
  FormControl,
  IconButton,
  InputAdornment,
  Link,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  Menu,
  MenuItem,
  Paper,
  Select,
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
import AddIcon from '@mui/icons-material/Add';
import ArchiveOutlinedIcon from '@mui/icons-material/ArchiveOutlined';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import CloudUploadOutlinedIcon from '@mui/icons-material/CloudUploadOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import EventRepeatOutlinedIcon from '@mui/icons-material/EventRepeatOutlined';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import GroupOutlinedIcon from '@mui/icons-material/GroupOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import SearchIcon from '@mui/icons-material/Search';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import StickyNote2OutlinedIcon from '@mui/icons-material/StickyNote2Outlined';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import ViewListOutlinedIcon from '@mui/icons-material/ViewListOutlined';
import {
  PREVIEW_SIMULATED_TOAST,
  createMemberAdmin,
  createTeam,
  deleteMemberAdmin,
  deleteTeam,
  fetchAcademicTerms,
  fetchAdminAuditLogs,
  fetchAdminChangeRequests,
  fetchAllMembersAdmin,
  fetchAppSettings,
  fetchChangeRequestsAdmin,
  fetchClubNotes,
  fetchErrorFeedbackReports,
  fetchFormerMembers,
  fetchMyConversations,
  fetchSuperAdmins,
  fetchTeams,
  fetchTermSnapshots,
  updateMemberAdmin,
  updateTeam,
} from '../lib/api';
import {
  downloadFormerMembersExcel,
  downloadMissingIsgExcel,
  downloadSummaryExcel,
  downloadTeamDetailedExcel,
} from '../lib/exportExcel';
import {
  downloadMissingIsgPdf,
  downloadSummaryPdf,
  downloadTeamDetailedPdf,
} from '../lib/exportPdf';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  TEAM_STATUSES,
  type AcademicTerm,
  type AdminAuditLog,
  type AdminChangeRequest,
  type ChangeRequest,
  type ClubNote,
  type FormerMember,
  type Member,
  type SuperAdmin,
  type Team,
  type TeamStatus,
  type TermSnapshot,
} from '../types/database';
import { Navbar } from './Navbar';
import { IsgBadge, MemberEmailCell, RoleBadge, TeamStatusBadge } from './StatusBadge';
import { NO_EMAIL_WARNING_TOAST } from '../lib/emailUtils';
import { TeamFormModal } from './TeamFormModal';
import { MemberFormModal } from './MemberFormModal';
import { NotificationsDrawer } from './NotificationsDrawer';
import { ChangeRequestDiffModal } from './ChangeRequestDiffModal';
import { DriveSyncModal } from './DriveSyncModal';
import { ClubNotesTab } from './ClubNotesTab';
import { AdminManagementTab } from './AdminManagementTab';
import { TeamsOverviewTab } from './TeamsOverviewTab';
import { FormerMembersTab } from './FormerMembersTab';
import { MessagesTab } from './MessagesTab';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { AdminContactFooter } from './AdminContactFooter';
import { PreviewPickerModal } from './PreviewModeUI';
import { TermHistoryTab } from './TermHistoryTab';
import { getSuggestedNextTermLabel, TermTransitionModal } from './TermTransitionModal';
import {
  ReportErrorToFounderModal,
  type FounderErrorReportPayload,
} from './ReportErrorToFounderModal';

type AdminTab = 'overview' | 'teams' | 'former_members' | 'messages' | 'notes' | 'terms' | 'admins';

export function SuperAdminView() {
  const { profile, realProfile, isPreviewMode, previewTarget } = useAuth();
  const { showToast } = useToast();

  const canExportAndDrive = Boolean(profile?.is_founder || profile?.can_manage_admins);
  const canViewTcNo = canExportAndDrive;
  const isEffectiveFounder = Boolean(profile?.is_founder) && !isPreviewMode;
  const canReportErrorToFounder =
    !profile?.is_founder &&
    (profile?.email ?? '').toLowerCase() !== 'saidnumancaliskan1@gmail.com';

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [teams, setTeams] = useState<Team[]>([]);
  const [allMembers, setAllMembers] = useState<Member[]>([]);
  const [formerMembers, setFormerMembers] = useState<FormerMember[]>([]);
  const [clubNotes, setClubNotes] = useState<ClubNote[]>([]);
  const [superAdmins, setSuperAdmins] = useState<SuperAdmin[]>([]);
  const [adminRequests, setAdminRequests] = useState<AdminChangeRequest[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [changeRequests, setChangeRequests] = useState<ChangeRequest[]>([]);
  const [totalUnreadMessages, setTotalUnreadMessages] = useState(0);
  const [realtimeSignal, setRealtimeSignal] = useState(0);
  const [exportErrorReport, setExportErrorReport] = useState<{
    payload: FounderErrorReportPayload;
    reported: boolean;
  } | null>(null);
  const [exportReportModalOpen, setExportReportModalOpen] = useState(false);
  const [academicTerms, setAcademicTerms] = useState<AcademicTerm[]>([]);
  const [termSnapshots, setTermSnapshots] = useState<TermSnapshot[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & selection
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | TeamStatus>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');

  // Modals & Drawers
  const [teamModal, setTeamModal] = useState<null | { mode: 'create' } | { mode: 'edit'; team: Team }>(null);
  const [memberModal, setMemberModal] = useState<
    null | { mode: 'create'; teamId: string } | { mode: 'edit'; member: Member }
  >(null);
  const [deleteTarget, setDeleteTarget] = useState<
    null | { kind: 'team'; team: Team } | { kind: 'member'; member: Member; teamName: string }
  >(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [inspectingRequestId, setInspectingRequestId] = useState<string | null>(null);
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [previewPickerOpen, setPreviewPickerOpen] = useState(false);
  const [termTransitionOpen, setTermTransitionOpen] = useState(false);
  const [exportMenuAnchor, setExportMenuAnchor] = useState<null | HTMLElement>(null);

  // Inline team rename state (Super Admin)
  const [isEditingTeamName, setIsEditingTeamName] = useState(false);
  const [inlineTeamName, setInlineTeamName] = useState('');
  const [inlineNameError, setInlineNameError] = useState<string | null>(null);
  const [savingInlineName, setSavingInlineName] = useState(false);

  const refreshUnreadMessages = useCallback(async () => {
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
      const [convs, reports] = await Promise.all([
        fetchMyConversations(previewEmail),
        isEffectiveFounder ? fetchErrorFeedbackReports().catch(() => []) : Promise.resolve([]),
      ]);
      const convUnread = convs.reduce((sum, c) => sum + (c.unread_count || 0), 0);
      const reportUnread = reports.filter((r) => !r.is_resolved).length;
      setTotalUnreadMessages(convUnread + reportUnread);
    } catch {
      // silent
    }
  }, [isPreviewMode, realProfile?.is_founder, previewTarget?.email, isEffectiveFounder]);

  const loadAllData = useCallback(async () => {
    try {
      const [
        teamList,
        memberList,
        formerList,
        noteList,
        adminList,
        adminReqList,
        auditLogList,
        appSettings,
        reqList,
        termList,
        snapshotList,
      ] = await Promise.all([
        fetchTeams(),
        fetchAllMembersAdmin(canViewTcNo),
        fetchFormerMembers(),
        fetchClubNotes(),
        fetchSuperAdmins(),
        fetchAdminChangeRequests().catch(() => [] as AdminChangeRequest[]),
        fetchAdminAuditLogs().catch(() => [] as AdminAuditLog[]),
        fetchAppSettings(),
        fetchChangeRequestsAdmin(),
        fetchAcademicTerms().catch(() => [] as AcademicTerm[]),
        fetchTermSnapshots().catch(() => [] as TermSnapshot[]),
      ]);
      setTeams(teamList);
      setAllMembers(memberList);
      setFormerMembers(formerList);
      setClubNotes(noteList);
      setSuperAdmins(adminList);
      setAdminRequests(adminReqList);
      setAuditLogs(auditLogList);
      setSettings(appSettings);
      setChangeRequests(reqList);
      setAcademicTerms(termList);
      setTermSnapshots(snapshotList);
      setSelectedTeamId((prev) => {
        if (prev && teamList.some((t) => t.id === prev)) return prev;
        return teamList[0]?.id ?? '';
      });
      void refreshUnreadMessages();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Veriler yüklenemedi.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast, canViewTcNo, refreshUnreadMessages]);

  const refreshRequestsOnly = useCallback(async () => {
    try {
      const [reqList, adminReqList, adminList, auditList] = await Promise.all([
        fetchChangeRequestsAdmin(),
        fetchAdminChangeRequests().catch(() => [] as AdminChangeRequest[]),
        fetchSuperAdmins().catch(() => [] as SuperAdmin[]),
        fetchAdminAuditLogs().catch(() => [] as AdminAuditLog[]),
      ]);
      setChangeRequests(reqList);
      setAdminRequests(adminReqList);
      if (adminList.length > 0) setSuperAdmins(adminList);
      setAuditLogs(auditList);
    } catch {
      // silent refresh failure
    }
  }, []);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  // Tek hafif Realtime kanalı: onay talepleri + yeni mesajlaşma + Kurucu hata/geri bildirimleri
  useEffect(() => {
    if (isPreviewMode) return;
    const channel = supabase
      .channel('admin-realtime-updates')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'change_requests' },
        () => {
          void refreshRequestsOnly();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'change_request_items' },
        () => {
          void refreshRequestsOnly();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'admin_change_requests' },
        () => {
          void refreshRequestsOnly();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'admin_audit_logs' },
        () => {
          void refreshRequestsOnly();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages' },
        () => {
          setRealtimeSignal((n) => n + 1);
          void refreshUnreadMessages();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'conversations' },
        () => {
          setRealtimeSignal((n) => n + 1);
          void refreshUnreadMessages();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'error_feedback_reports' },
        () => {
          if (isEffectiveFounder) {
            setRealtimeSignal((n) => n + 1);
            void refreshUnreadMessages();
          }
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [refreshRequestsOnly, refreshUnreadMessages, isPreviewMode, isEffectiveFounder]);

  const activeTerm = useMemo(
    () => academicTerms.find((t) => t.is_active) ?? null,
    [academicTerms],
  );

  const isJuneTransitionReady = useMemo(() => {
    if (!activeTerm) return false;
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth(); // 5 = Haziran (0-indexed)
    return year > activeTerm.end_year || (year === activeTerm.end_year && month >= 5);
  }, [activeTerm]);

  const pendingRequests = useMemo(
    () => changeRequests.filter((r) => r.resolved_at === null),
    [changeRequests],
  );

  const visibleAdminRequestsForDrawer = useMemo(() => {
    if (!profile) return [] as AdminChangeRequest[];
    if (profile.is_founder) return adminRequests;
    if (profile.can_manage_admins) {
      const fullAdminEmails = new Set(
        superAdmins.filter((a) => a.can_manage_admins || a.is_founder).map((a) => a.email.toLowerCase()),
      );
      return adminRequests.filter((r) => {
        if (r.action_type === 'add_admin') return true;
        if (r.action_type === 'remove_admin') {
          return !fullAdminEmails.has(r.target_email.toLowerCase());
        }
        return false;
      });
    }
    return [] as AdminChangeRequest[];
  }, [adminRequests, profile, superAdmins]);

  const pendingAdminRequestsCount = useMemo(
    () => visibleAdminRequestsForDrawer.filter((r) => r.status === 'pending').length,
    [visibleAdminRequestsForDrawer],
  );

  const totalPendingBadgeCount = pendingRequests.length + pendingAdminRequestsCount;

  const pendingTeamIds = useMemo(
    () => new Set(pendingRequests.map((r) => r.team_id)),
    [pendingRequests],
  );

  const inspectingRequest = useMemo(
    () => changeRequests.find((r) => r.id === inspectingRequestId) ?? null,
    [changeRequests, inspectingRequestId],
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const t of teams) {
      if (t.category?.trim()) set.add(t.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [teams]);

  const filteredTeams = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr');
    return teams.filter((team) => {
      if (statusFilter !== 'ALL' && team.status !== statusFilter) return false;
      if (categoryFilter !== 'ALL' && team.category.trim() !== categoryFilter) return false;
      if (!q) return true;
      if (team.name.toLocaleLowerCase('tr').includes(q)) return true;
      if (team.category.toLocaleLowerCase('tr').includes(q)) return true;
      const teamMembers = allMembers.filter((m) => m.team_id === team.id);
      return teamMembers.some(
        (m) =>
          m.full_name.toLocaleLowerCase('tr').includes(q) ||
          (m.email ?? '').toLocaleLowerCase('tr').includes(q) ||
          (m.secondary_email ?? '').toLocaleLowerCase('tr').includes(q) ||
          (canViewTcNo && (m.tc_no ?? '').includes(q)),
      );
    });
  }, [teams, allMembers, searchQuery, statusFilter, categoryFilter, canViewTcNo]);

  const selectedTeam = useMemo(
    () => teams.find((t) => t.id === selectedTeamId) ?? null,
    [teams, selectedTeamId],
  );

  useEffect(() => {
    setIsEditingTeamName(false);
    setInlineNameError(null);
  }, [selectedTeamId]);

  const startAdminInlineRename = () => {
    if (!selectedTeam) return;
    setInlineTeamName(selectedTeam.name);
    setInlineNameError(null);
    setIsEditingTeamName(true);
  };

  const confirmAdminInlineRename = async () => {
    if (!selectedTeam || savingInlineName) return;
    const cleaned = inlineTeamName.trim();
    if (!cleaned) {
      setInlineNameError('Takım adı boş bırakılamaz.');
      return;
    }
    if (cleaned === selectedTeam.name.trim()) {
      setIsEditingTeamName(false);
      setInlineNameError(null);
      return;
    }
    if (isPreviewMode) {
      setIsEditingTeamName(false);
      setInlineNameError(null);
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      return;
    }
    try {
      setSavingInlineName(true);
      await updateTeam(selectedTeam.id, { name: cleaned });
      setTeams((prev) => prev.map((t) => (t.id === selectedTeam.id ? { ...t, name: cleaned } : t)));
      showToast('Takım adı güncellendi.', 'success');
      setIsEditingTeamName(false);
      setInlineNameError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Takım adı güncellenemedi.';
      setInlineNameError(msg);
      showToast(msg, 'error');
    } finally {
      setSavingInlineName(false);
    }
  };

  const selectedTeamMembers = useMemo(() => {
    if (!selectedTeam) return [];
    return allMembers
      .filter((m) => m.team_id === selectedTeam.id)
      .sort((a, b) => {
        if (a.role === 'Takım Kaptanı' && b.role !== 'Takım Kaptanı') return -1;
        if (a.role !== 'Takım Kaptanı' && b.role === 'Takım Kaptanı') return 1;
        return a.full_name.localeCompare(b.full_name, 'tr');
      });
  }, [allMembers, selectedTeam]);

  const selectedTeamCaptainCount = useMemo(
    () => selectedTeamMembers.filter((m) => m.role === 'Takım Kaptanı').length,
    [selectedTeamMembers],
  );

  const confirmDeleteTeam = async (team: Team) => {
    if (isPreviewMode) {
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      return;
    }
    try {
      await deleteTeam(team.id);
      showToast(`"${team.name}" takımı silindi (Drive arşivi korundu).`, 'success');
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Takım silinemedi.', 'error');
    }
  };

  const handleToggleIsg = async (member: Member) => {
    if (isPreviewMode) {
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      return;
    }
    try {
      const next = !Boolean(member.isg_status);
      await updateMemberAdmin(member.id, { isg_status: next });
      setAllMembers((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, isg_status: next } : m)),
      );
      showToast(`${member.full_name} İSG durumu güncellendi.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'İSG durumu güncellenemedi.', 'error');
    }
  };

  const confirmDeleteMember = async (member: Member) => {
    if (isPreviewMode) {
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      return;
    }
    try {
      await deleteMemberAdmin(member.id);
      showToast(`${member.full_name} takımdan çıkarıldı ve Eski Üyeler arşivine aktarıldı.`, 'success');
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Üye silinemedi.', 'error');
    }
  };

  const runExport = async (fn: () => Promise<void> | void, label: string) => {
    setExportMenuAnchor(null);
    try {
      setExportErrorReport(null);
      await fn();
      showToast(`${label} indirildi.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Dışa aktarma başarısız.';
      showToast(msg, 'error');
      if (canReportErrorToFounder) {
        setExportErrorReport({
          payload: {
            operation: `Dışa Aktar (${label})`,
            termLabel: activeTerm?.label,
            errorMessage: msg,
          },
          reported: false,
        });
      }
    }
  };

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', bgcolor: 'background.default' }}>
      <Navbar
        pendingCount={totalPendingBadgeCount}
        onOpenNotifications={() => setDrawerOpen(true)}
        onOpenPreviewPicker={() => setPreviewPickerOpen(true)}
      />

      <Box
        component="main"
        sx={{ flex: 1, width: '100%', maxWidth: 1280, mx: 'auto', px: { xs: 2, sm: 3 }, py: 3 }}
      >
        <Stack spacing={2.5}>
          {/* 1 Haziran Dönem Geçişi Bildirim Çubuğu */}
          {isJuneTransitionReady && activeTerm && canExportAndDrive && (
            <Alert
              severity="warning"
              variant="outlined"
              icon={<EventRepeatOutlinedIcon fontSize="small" />}
              action={
                <Button
                  size="small"
                  variant="contained"
                  color="warning"
                  startIcon={<EventRepeatOutlinedIcon fontSize="small" />}
                  onClick={() => setTermTransitionOpen(true)}
                  sx={{ whiteSpace: 'nowrap' }}
                >
                  Yeni Döneme Geç
                </Button>
              }
            >
              <Typography variant="caption">
                Yeni döneme (<strong>{getSuggestedNextTermLabel(activeTerm)}</strong>) geçiş hazır. Aktif dönem:{' '}
                <strong>{activeTerm.label}</strong>.
              </Typography>
            </Alert>
          )}

          {/* Dışa Aktar Hata Bildirim Çubuğu */}
          {exportErrorReport && canReportErrorToFounder && (
            <Alert
              severity="error"
              variant="outlined"
              onClose={() => setExportErrorReport(null)}
              action={
                <Button
                  size="small"
                  variant="contained"
                  color="warning"
                  disabled={exportErrorReport.reported}
                  onClick={() => setExportReportModalOpen(true)}
                  sx={{ whiteSpace: 'nowrap', mr: 1 }}
                >
                  {exportErrorReport.reported ? 'Kurucu Admine İletildi ✓' : 'Hatayı Kurucu Admine İlet'}
                </Button>
              }
            >
              <Typography variant="caption">
                <strong>{exportErrorReport.payload.operation} hatası:</strong>{' '}
                {exportErrorReport.payload.errorMessage}
              </Typography>
            </Alert>
          )}

          {/* Süper Admin Üst Sekme Çubuğu ve Aksiyonlar */}
          <Stack
            direction={{ xs: 'column', lg: 'row' }}
            spacing={1.5}
            sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', lg: 'center' }, borderBottom: 1, borderColor: 'divider' }}
          >
            <Tabs
              value={activeTab}
              onChange={(_, val: AdminTab) => setActiveTab(val)}
              variant="scrollable"
              scrollButtons="auto"
              sx={{ minHeight: 44 }}
            >
              <Tab
                value="overview"
                icon={<ViewListOutlinedIcon fontSize="small" />}
                iconPosition="start"
                label={`Genel Özet (${teams.length})`}
              />
              <Tab
                value="teams"
                icon={<GroupOutlinedIcon fontSize="small" />}
                iconPosition="start"
                label="Takımlar & Üyeler"
              />
              <Tab
                value="former_members"
                icon={<ArchiveOutlinedIcon fontSize="small" />}
                iconPosition="start"
                label={`Eski Üyeler (${formerMembers.length})`}
              />
              <Tab
                value="messages"
                icon={
                  <Badge badgeContent={totalUnreadMessages} color="error" max={99}>
                    <ForumOutlinedIcon fontSize="small" />
                  </Badge>
                }
                iconPosition="start"
                label="Mesajlar"
              />
              <Tab
                value="notes"
                icon={<StickyNote2OutlinedIcon fontSize="small" />}
                iconPosition="start"
                label={`Kulüp Notları (${clubNotes.length})`}
              />
              <Tab
                value="terms"
                icon={<CalendarMonthOutlinedIcon fontSize="small" />}
                iconPosition="start"
                label={
                  <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                    <span>Dönem Geçmişi</span>
                    {activeTerm && (
                      <Chip
                        label={activeTerm.label}
                        size="small"
                        color="primary"
                        variant="outlined"
                        sx={{ height: 18, fontSize: '0.66rem' }}
                      />
                    )}
                  </Stack>
                }
              />
              <Tab
                value="admins"
                icon={<ShieldOutlinedIcon fontSize="small" />}
                iconPosition="start"
                label={`Admin Yönetimi (${superAdmins.length})`}
              />
            </Tabs>

            {(activeTab === 'overview' || activeTab === 'teams') && (
              <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap', pb: { xs: 1.25, lg: 0.75 } }}>
                {canExportAndDrive && (
                  <>
                    <Button
                      variant="outlined"
                      color="inherit"
                      size="small"
                      startIcon={<DownloadOutlinedIcon fontSize="small" />}
                      onClick={(e) => setExportMenuAnchor(e.currentTarget)}
                      sx={{ borderColor: 'divider' }}
                    >
                      Dışa Aktar
                    </Button>
                    <Menu
                      anchorEl={exportMenuAnchor}
                      open={Boolean(exportMenuAnchor)}
                      onClose={() => setExportMenuAnchor(null)}
                      slotProps={{ paper: { sx: { width: 310, maxWidth: 'calc(100vw - 32px)' } } }}
                    >
                      <ListSubheader sx={{ fontSize: '0.7rem', fontWeight: 700, lineHeight: '30px' }}>
                        PDF RAPORLARI (T.C. HARİÇ)
                      </ListSubheader>
                      <MenuItem
                        onClick={() =>
                          void runExport(
                            () => downloadSummaryPdf(teams, allMembers, activeTerm?.label),
                            'Tüm Takımlar Özet PDF',
                          )
                        }
                      >
                        <ListItemIcon>
                          <DescriptionOutlinedIcon fontSize="small" color="error" />
                        </ListItemIcon>
                        <ListItemText slotProps={{ primary: { variant: 'caption', sx: { whiteSpace: 'normal' } } }}>
                          Tüm Takımlar Özet Raporu (PDF)
                        </ListItemText>
                      </MenuItem>
                      {selectedTeam && (
                        <MenuItem
                          onClick={() =>
                            void runExport(
                              () =>
                                downloadTeamDetailedPdf(teams, allMembers, selectedTeam, activeTerm?.label),
                              `${selectedTeam.name} Detaylı PDF`,
                            )
                          }
                        >
                          <ListItemIcon>
                            <DescriptionOutlinedIcon fontSize="small" color="error" />
                          </ListItemIcon>
                          <ListItemText slotProps={{ primary: { variant: 'caption', sx: { whiteSpace: 'normal' } } }}>
                            Seçili Takım Üye &amp; İSG ({selectedTeam.name}) (PDF)
                          </ListItemText>
                        </MenuItem>
                      )}
                      <MenuItem
                        onClick={() =>
                          void runExport(
                            () => downloadTeamDetailedPdf(teams, allMembers, undefined, activeTerm?.label),
                            'Tüm Takımlar Sayfa Sayfa PDF',
                          )
                        }
                      >
                        <ListItemIcon>
                          <DescriptionOutlinedIcon fontSize="small" color="error" />
                        </ListItemIcon>
                        <ListItemText slotProps={{ primary: { variant: 'caption', sx: { whiteSpace: 'normal' } } }}>
                          Tüm Takımlar Sayfa Sayfa Liste (PDF)
                        </ListItemText>
                      </MenuItem>
                      <MenuItem
                        onClick={() =>
                          void runExport(
                            () => downloadMissingIsgPdf(teams, allMembers, activeTerm?.label),
                            'İSG Eksik Üyeler PDF',
                          )
                        }
                      >
                        <ListItemIcon>
                          <DescriptionOutlinedIcon fontSize="small" color="error" />
                        </ListItemIcon>
                        <ListItemText slotProps={{ primary: { variant: 'caption', sx: { whiteSpace: 'normal' } } }}>
                          İSG Eksik Olan Üyeler Raporu (PDF)
                        </ListItemText>
                      </MenuItem>

                      <Divider sx={{ my: 0.5 }} />
                      <ListSubheader sx={{ fontSize: '0.7rem', fontWeight: 700, lineHeight: '30px' }}>
                        EXCEL (.XLSX — T.C. DAHİL)
                      </ListSubheader>
                      <MenuItem
                        onClick={() =>
                          void runExport(() => downloadSummaryExcel(teams, allMembers), 'Tüm Takımlar Özet Excel')
                        }
                      >
                        <ListItemIcon>
                          <TableChartOutlinedIcon fontSize="small" color="success" />
                        </ListItemIcon>
                        <ListItemText slotProps={{ primary: { variant: 'caption', sx: { whiteSpace: 'normal' } } }}>
                          Tüm Takımlar Özet Raporu (.xlsx)
                        </ListItemText>
                      </MenuItem>
                      {selectedTeam && (
                        <MenuItem
                          onClick={() =>
                            void runExport(
                              () => downloadTeamDetailedExcel(teams, allMembers, selectedTeam),
                              `${selectedTeam.name} Detaylı Excel`,
                            )
                          }
                        >
                          <ListItemIcon>
                            <TableChartOutlinedIcon fontSize="small" color="success" />
                          </ListItemIcon>
                          <ListItemText slotProps={{ primary: { variant: 'caption', sx: { whiteSpace: 'normal' } } }}>
                            Seçili Takım Üye &amp; İSG ({selectedTeam.name}) (.xlsx)
                          </ListItemText>
                        </MenuItem>
                      )}
                      <MenuItem
                        onClick={() =>
                          void runExport(
                            () => downloadTeamDetailedExcel(teams, allMembers),
                            'Tüm Takımlar Detaylı Excel',
                          )
                        }
                      >
                        <ListItemIcon>
                          <TableChartOutlinedIcon fontSize="small" color="success" />
                        </ListItemIcon>
                        <ListItemText slotProps={{ primary: { variant: 'caption', sx: { whiteSpace: 'normal' } } }}>
                          Tüm Takımlar Detaylı Liste (.xlsx)
                        </ListItemText>
                      </MenuItem>
                      <MenuItem
                        onClick={() =>
                          void runExport(() => downloadMissingIsgExcel(teams, allMembers), 'İSG Eksik Üyeler Excel')
                        }
                      >
                        <ListItemIcon>
                          <TableChartOutlinedIcon fontSize="small" color="success" />
                        </ListItemIcon>
                        <ListItemText slotProps={{ primary: { variant: 'caption', sx: { whiteSpace: 'normal' } } }}>
                          İSG Eksik Olan Üyeler Raporu (.xlsx)
                        </ListItemText>
                      </MenuItem>
                      <MenuItem
                        onClick={() =>
                          void runExport(
                            () => downloadFormerMembersExcel(formerMembers, activeTerm?.label),
                            'Eski Üyeler Excel',
                          )
                        }
                      >
                        <ListItemIcon>
                          <TableChartOutlinedIcon fontSize="small" color="success" />
                        </ListItemIcon>
                        <ListItemText slotProps={{ primary: { variant: 'caption', sx: { whiteSpace: 'normal' } } }}>
                          Eski Üyeler Arşivi (eski_uyeler_tumdonem.xlsx)
                        </ListItemText>
                      </MenuItem>
                    </Menu>

                    <Button
                      variant="outlined"
                      color="primary"
                      size="small"
                      startIcon={<CloudUploadOutlinedIcon fontSize="small" />}
                      onClick={() => setDriveModalOpen(true)}
                    >
                      Drive Güncelle
                    </Button>
                  </>
                )}

                <Button
                  variant="contained"
                  size="small"
                  startIcon={<AddIcon fontSize="small" />}
                  onClick={() => setTeamModal({ mode: 'create' })}
                >
                  Yeni Takım
                </Button>
              </Stack>
            )}
          </Stack>

          {loading ? (
            <Paper sx={{ p: 6, textAlign: 'center' }}>
              <Typography variant="body2" color="text.secondary">
                Veriler yükleniyor...
              </Typography>
            </Paper>
          ) : activeTab === 'former_members' ? (
            <FormerMembersTab
              formerMembers={formerMembers}
              activeSeasonLabel={activeTerm?.label}
              canExport={canExportAndDrive}
              canViewTcNo={canViewTcNo}
            />
          ) : activeTab === 'messages' ? (
            <MessagesTab
              realtimeSignal={realtimeSignal}
              onUnreadChange={refreshUnreadMessages}
            />
          ) : activeTab === 'notes' ? (
            <ClubNotesTab notes={clubNotes} onRefresh={loadAllData} />
          ) : activeTab === 'terms' ? (
            <TermHistoryTab
              terms={academicTerms}
              snapshots={termSnapshots}
              activeTerm={activeTerm}
              canManageTerms={canExportAndDrive}
              canViewTcNo={canViewTcNo}
              onOpenTransitionModal={() => setTermTransitionOpen(true)}
            />
          ) : activeTab === 'admins' ? (
            <AdminManagementTab
              admins={superAdmins}
              auditLogs={auditLogs}
              adminRequests={adminRequests}
              onRefresh={loadAllData}
            />
          ) : (
            <Stack spacing={2}>
              {/* Arama & Filtre Çubuğu */}
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                <TextField
                  fullWidth
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={canViewTcNo ? 'Takım, kategori, üye veya T.C. ara...' : 'Takım, kategori veya üye ara...'}
                  slotProps={{
                    input: {
                      startAdornment: (
                        <InputAdornment position="start">
                          <SearchIcon fontSize="small" color="action" />
                        </InputAdornment>
                      ),
                    },
                  }}
                />
                <FormControl size="small" sx={{ minWidth: { xs: '100%', sm: 170 } }}>
                  <Select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as 'ALL' | TeamStatus)}
                    inputProps={{ 'aria-label': 'Durum Filtresi' }}
                  >
                    <MenuItem value="ALL">Tüm Durumlar</MenuItem>
                    {TEAM_STATUSES.map((s) => (
                      <MenuItem key={s} value={s}>
                        {s}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <FormControl size="small" sx={{ minWidth: { xs: '100%', sm: 200 } }}>
                  <Select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    inputProps={{ 'aria-label': 'Kategori Filtresi' }}
                  >
                    <MenuItem value="ALL">Tüm Kategoriler</MenuItem>
                    {categories.map((c) => (
                      <MenuItem key={c} value={c}>
                        {c}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Stack>

              {activeTab === 'overview' ? (
                <TeamsOverviewTab
                  teams={filteredTeams}
                  allMembers={allMembers}
                  pendingTeamIds={pendingTeamIds}
                  onSelectTeam={(teamId) => {
                    setSelectedTeamId(teamId);
                    setActiveTab('teams');
                  }}
                />
              ) : (
                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr', lg: '330px 1fr' },
                    gap: 2.5,
                    alignItems: 'start',
                  }}
                >
                  {/* Sol: Takım Listesi */}
                  <Paper sx={{ overflow: 'hidden' }}>
                    <Box sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider', bgcolor: 'background.default' }}>
                      <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, textTransform: 'uppercase' }}>
                        Takımlar ({filteredTeams.length})
                      </Typography>
                    </Box>
                    {filteredTeams.length === 0 ? (
                      <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center', display: 'block', py: 4 }}>
                        Filtreye uygun takım bulunamadı.
                      </Typography>
                    ) : (
                      <List disablePadding sx={{ maxHeight: '65vh', overflowY: 'auto' }}>
                        {filteredTeams.map((team, idx) => {
                          const tMembers = allMembers.filter((m) => m.team_id === team.id);
                          const isgOk = tMembers.filter((m) => m.isg_status).length;
                          const isSelected = team.id === selectedTeamId;
                          const hasPending = pendingTeamIds.has(team.id);

                          return (
                            <ListItemButton
                              key={team.id}
                              selected={isSelected}
                              divider={idx < filteredTeams.length - 1}
                              onClick={() => setSelectedTeamId(team.id)}
                              sx={{
                                py: 1.25,
                                px: 2,
                                borderLeft: 3,
                                borderLeftColor: isSelected ? 'primary.main' : 'transparent',
                                display: 'block',
                              }}
                            >
                              <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                                <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                                  {team.name}
                                </Typography>
                                <TeamStatusBadge status={team.status} />
                              </Stack>
                              <Stack
                                direction="row"
                                spacing={1}
                                sx={{ justifyContent: 'space-between', alignItems: 'center', mt: 0.5 }}
                              >
                                <Typography variant="caption" color="text.secondary" noWrap>
                                  {team.category || 'Kategori belirtilmemiş'}
                                </Typography>
                                <Typography
                                  variant="caption"
                                  color="text.secondary"
                                  sx={{ flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {tMembers.length} üye • İSG {isgOk}/{tMembers.length}
                                </Typography>
                              </Stack>
                              {hasPending && (
                                <Chip
                                  label="Onay bekleyen talep var"
                                  color="warning"
                                  variant="outlined"
                                  size="small"
                                  sx={{ mt: 0.75, height: 20, fontSize: '0.68rem' }}
                                />
                              )}
                            </ListItemButton>
                          );
                        })}
                      </List>
                    )}
                  </Paper>

                  {/* Sağ: Seçili Takım Detayı ve Üye CRUD */}
                  <Stack spacing={2}>
                    {selectedTeam ? (
                      <>
                        <Paper sx={{ p: 2.5 }}>
                          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 2 }}>
                            <Box sx={{ minWidth: 0 }}>
                              {isEditingTeamName ? (
                                <Stack spacing={0.5}>
                                  <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                                    <TextField
                                      autoFocus
                                      size="small"
                                      disabled={savingInlineName}
                                      error={Boolean(inlineNameError)}
                                      value={inlineTeamName}
                                      onChange={(e) => {
                                        setInlineTeamName(e.target.value);
                                        if (inlineNameError) setInlineNameError(null);
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          void confirmAdminInlineRename();
                                        } else if (e.key === 'Escape') {
                                          e.preventDefault();
                                          setIsEditingTeamName(false);
                                          setInlineNameError(null);
                                        }
                                      }}
                                      slotProps={{ htmlInput: { 'aria-label': 'Takım adını düzenle' } }}
                                    />
                                    <Tooltip title="Onayla">
                                      <IconButton
                                        size="small"
                                        color="success"
                                        disabled={savingInlineName}
                                        onClick={() => void confirmAdminInlineRename()}
                                        aria-label="Takım adını onayla"
                                        sx={{ border: 1, borderColor: 'success.main' }}
                                      >
                                        <CheckIcon fontSize="small" />
                                      </IconButton>
                                    </Tooltip>
                                    <Tooltip title="Vazgeç">
                                      <IconButton
                                        size="small"
                                        disabled={savingInlineName}
                                        onClick={() => {
                                          setIsEditingTeamName(false);
                                          setInlineNameError(null);
                                        }}
                                        aria-label="Düzenlemeden vazgeç"
                                        sx={{ border: 1, borderColor: 'divider' }}
                                      >
                                        <CloseIcon fontSize="small" />
                                      </IconButton>
                                    </Tooltip>
                                    <TeamStatusBadge status={selectedTeam.status} />
                                  </Stack>
                                  {inlineNameError && (
                                    <Typography variant="caption" color="error">
                                      {inlineNameError}
                                    </Typography>
                                  )}
                                </Stack>
                              ) : (
                                <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                                  <Typography variant="h6">{selectedTeam.name}</Typography>
                                  <Tooltip title="Takım adını düzenle">
                                    <IconButton
                                      size="small"
                                      onClick={startAdminInlineRename}
                                      aria-label="Takım adını düzenle"
                                    >
                                      <EditOutlinedIcon fontSize="small" />
                                    </IconButton>
                                  </Tooltip>
                                  <TeamStatusBadge status={selectedTeam.status} />
                                </Stack>
                              )}
                              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                                {selectedTeam.category || 'Kategori belirtilmemiş'}
                                {selectedTeam.drive_file_name && ` • Drive: ${selectedTeam.drive_file_name}`}
                              </Typography>
                            </Box>

                            <Stack direction="row" spacing={1}>
                              <Button
                                size="small"
                                variant="outlined"
                                color="inherit"
                                startIcon={<EditOutlinedIcon fontSize="small" />}
                                onClick={() => setTeamModal({ mode: 'edit', team: selectedTeam })}
                                sx={{ borderColor: 'divider' }}
                              >
                                Düzenle
                              </Button>
                              <Button
                                size="small"
                                variant="outlined"
                                color="error"
                                startIcon={<DeleteOutlineIcon fontSize="small" />}
                                onClick={() => setDeleteTarget({ kind: 'team', team: selectedTeam })}
                              >
                                Sil
                              </Button>
                            </Stack>
                          </Stack>

                          {selectedTeam.contact_note && (
                            <Box sx={{ mt: 2, px: 1.75, py: 1, bgcolor: 'background.default', borderRadius: 1 }}>
                              <Typography variant="caption" color="text.secondary">
                                <strong>İletişim / Durum Notu:</strong> {selectedTeam.contact_note}
                              </Typography>
                            </Box>
                          )}
                        </Paper>

                        <TableContainer component={Paper}>
                          <Stack
                            direction="row"
                            sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1, px: 2.5, py: 1.75, borderBottom: 1, borderColor: 'divider' }}
                          >
                            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                              Üyeler ({selectedTeamMembers.length}) • Kaptan ({selectedTeamCaptainCount}/2)
                            </Typography>
                            <Button
                              variant="contained"
                              size="small"
                              startIcon={<AddIcon fontSize="small" />}
                              onClick={() => setMemberModal({ mode: 'create', teamId: selectedTeam.id })}
                            >
                              Üye Ekle
                            </Button>
                          </Stack>

                          <Table size="small">
                            <TableHead>
                              <TableRow>
                                <TableCell>Ad-Soyad</TableCell>
                                <TableCell>Görev</TableCell>
                                <TableCell>İletişim</TableCell>
                                <TableCell>Öğrenci / Bölüm</TableCell>
                                {canViewTcNo && <TableCell>T.C. Kimlik No</TableCell>}
                                <TableCell>İSG Durumu</TableCell>
                                <TableCell align="right">İşlem</TableCell>
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              {selectedTeamMembers.map((m) => (
                                <TableRow key={m.id} hover>
                                  <TableCell sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                                    {m.full_name}
                                  </TableCell>
                                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                                    <RoleBadge role={m.role} />
                                  </TableCell>
                                  <TableCell>
                                    <Stack spacing={0.25}>
                                      <Typography variant="caption" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                                        {m.phone || '—'}
                                      </Typography>
                                      <MemberEmailCell
                                        email={m.email}
                                        secondaryEmail={m.secondary_email}
                                        muted
                                      />
                                    </Stack>
                                  </TableCell>
                                  <TableCell>
                                    <Typography variant="caption" sx={{ display: 'block', fontVariantNumeric: 'tabular-nums' }}>
                                      {m.student_no || '—'}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary">
                                      {m.department || ''}
                                    </Typography>
                                  </TableCell>
                                  {canViewTcNo && (
                                    <TableCell sx={{ fontFamily: 'monospace', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                                      <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'inherit' }}>
                                        {m.tc_no || '—'}
                                      </Typography>
                                    </TableCell>
                                  )}
                                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                                      <Tooltip title="İSG durumunu değiştir">
                                        <Box
                                          component="span"
                                          onClick={() => void handleToggleIsg(m)}
                                          sx={{ cursor: 'pointer', display: 'inline-flex' }}
                                        >
                                          <IsgBadge status={m.isg_status} />
                                        </Box>
                                      </Tooltip>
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
                                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                    <Tooltip title="Düzenle">
                                      <IconButton
                                        size="small"
                                        onClick={() => setMemberModal({ mode: 'edit', member: m })}
                                      >
                                        <EditOutlinedIcon fontSize="small" />
                                      </IconButton>
                                    </Tooltip>
                                    <Tooltip title="Sil">
                                      <IconButton
                                        size="small"
                                        color="error"
                                        onClick={() =>
                                          setDeleteTarget({
                                            kind: 'member',
                                            member: m,
                                            teamName: selectedTeam.name,
                                          })
                                        }
                                      >
                                        <DeleteOutlineIcon fontSize="small" />
                                      </IconButton>
                                    </Tooltip>
                                  </TableCell>
                                </TableRow>
                              ))}
                              {selectedTeamMembers.length === 0 && (
                                <TableRow>
                                  <TableCell colSpan={canViewTcNo ? 7 : 6} align="center" sx={{ py: 5 }}>
                                    <Typography variant="body2" color="text.secondary">
                                      Bu takımda henüz üye yok.
                                    </Typography>
                                  </TableCell>
                                </TableRow>
                              )}
                            </TableBody>
                          </Table>
                        </TableContainer>
                      </>
                    ) : (
                      <Paper sx={{ p: 6, textAlign: 'center', borderStyle: 'dashed' }}>
                        <Typography variant="body2" color="text.secondary">
                          Detaylarını görmek için soldan bir takım seçin veya yeni takım oluşturun.
                        </Typography>
                      </Paper>
                    )}
                  </Stack>
                </Box>
              )}
            </Stack>
          )}
        </Stack>
      </Box>

      <AdminContactFooter />

      {/* Çift Adımlı Silme Doğrulama Modalları */}
      {deleteTarget?.kind === 'team' && (
        <ConfirmDeleteModal
          title="Takımı Kalıcı Olarak Sil"
          description={`"${deleteTarget.team.name}" takımını ve bu takımdaki aktif üye kayıtlarını veritabanından silmek istediğinize emin misiniz?\n\nNot: Google Drive üzerindeki arşiv .xlsx dosyası ve Eski Üyeler arşivi kesinlikle silinmeyecektir.`}
          confirmLabel="Takımı Kalıcı Olarak Sil"
          requireConfirmText={deleteTarget.team.name}
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => confirmDeleteTeam(deleteTarget.team)}
        />
      )}

      {deleteTarget?.kind === 'member' && (
        <ConfirmDeleteModal
          title="Üyeyi Takımdan Sil"
          description={`${deleteTarget.member.full_name} adlı üyeyi ${deleteTarget.teamName} takımından silmek istediğinize emin misiniz?\n\nÜye kaydı Eski Üyeler arşivine aktarılacak ve bu takıma erişimi kapatılacaktır.`}
          confirmLabel="Üyeyi Sil ve Arşivle"
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => confirmDeleteMember(deleteTarget.member)}
        />
      )}

      {/* Modals & Drawers */}
      {teamModal?.mode === 'create' && (
        <TeamFormModal
          title="Yeni Takım Oluştur"
          draftKey="mmk_admin_team_create"
          onClose={() => setTeamModal(null)}
          onSave={async (vals) => {
            const created = await createTeam(vals);
            showToast(`"${created.name}" takımı oluşturuldu.`, 'success');
            await loadAllData();
            setSelectedTeamId(created.id);
          }}
        />
      )}

      {teamModal?.mode === 'edit' && (
        <TeamFormModal
          title="Takım Bilgilerini Düzenle"
          initial={teamModal.team}
          draftKey={`mmk_admin_team_edit_${teamModal.team.id}`}
          onClose={() => setTeamModal(null)}
          onSave={async (vals) => {
            await updateTeam(teamModal.team.id, vals);
            showToast('Takım güncellendi.', 'success');
            await loadAllData();
          }}
        />
      )}

      {memberModal?.mode === 'create' && (
        <MemberFormModal
          title="Yeni Üye Ekle"
          canEditIsg={true}
          canEditTcNo={canViewTcNo}
          existingCaptainCountExcludingSelf={selectedTeamCaptainCount}
          draftKey={`mmk_admin_member_create_${memberModal.teamId}`}
          onClose={() => setMemberModal(null)}
          onSave={async (vals) => {
            await createMemberAdmin({
              team_id: memberModal.teamId,
              ...vals,
            });
            if (!vals.email.trim()) {
              showToast(NO_EMAIL_WARNING_TOAST, 'warning');
            } else {
              showToast('Üye eklendi.', 'success');
            }
            await loadAllData();
          }}
        />
      )}

      {memberModal?.mode === 'edit' && (
        <MemberFormModal
          title="Üye Bilgilerini Düzenle"
          initial={memberModal.member}
          canEditIsg={true}
          canEditTcNo={canViewTcNo}
          existingCaptainCountExcludingSelf={
            selectedTeamCaptainCount - (memberModal.member.role === 'Takım Kaptanı' ? 1 : 0)
          }
          draftKey={`mmk_admin_member_edit_${memberModal.member.id}`}
          onClose={() => setMemberModal(null)}
          onSave={async (vals) => {
            await updateMemberAdmin(memberModal.member.id, vals);
            if (!vals.email.trim()) {
              showToast(NO_EMAIL_WARNING_TOAST, 'warning');
            } else {
              showToast('Üye güncellendi.', 'success');
            }
            await loadAllData();
          }}
        />
      )}

      <NotificationsDrawer
        open={drawerOpen}
        requests={changeRequests}
        adminRequests={visibleAdminRequestsForDrawer}
        onClose={() => setDrawerOpen(false)}
        onInspect={(req) => setInspectingRequestId(req.id)}
        onRefresh={loadAllData}
      />

      {inspectingRequest && (
        <ChangeRequestDiffModal
          request={inspectingRequest}
          onClose={() => setInspectingRequestId(null)}
          onResolved={loadAllData}
        />
      )}

      {driveModalOpen && canExportAndDrive && (
        <DriveSyncModal
          activeTerm={activeTerm}
          teams={teams}
          allMembers={allMembers}
          formerMembers={formerMembers}
          initialFolderId={settings.drive_folder_id || ''}
          onClose={() => setDriveModalOpen(false)}
          onFolderSaved={(folderId) =>
            setSettings((prev) => ({ ...prev, drive_folder_id: folderId }))
          }
          onSyncComplete={loadAllData}
        />
      )}

      {termTransitionOpen && activeTerm && canExportAndDrive && (
        <TermTransitionModal
          activeTerm={activeTerm}
          onClose={() => setTermTransitionOpen(false)}
          onSuccess={loadAllData}
        />
      )}

      {previewPickerOpen && (
        <PreviewPickerModal
          teams={teams}
          allMembers={allMembers}
          superAdmins={superAdmins}
          onClose={() => setPreviewPickerOpen(false)}
        />
      )}

      {exportReportModalOpen && exportErrorReport && canReportErrorToFounder && (
        <ReportErrorToFounderModal
          payload={exportErrorReport.payload}
          onClose={() => setExportReportModalOpen(false)}
          onSent={() =>
            setExportErrorReport((prev) => (prev ? { ...prev, reported: true } : null))
          }
        />
      )}
    </Box>
  );
}
