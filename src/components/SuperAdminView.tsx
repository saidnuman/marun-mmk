import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  CalendarArrowUp,
  CalendarClock,
  Check,
  CloudUpload,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  LayoutList,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Shield,
  StickyNote,
  Trash2,
  Users,
  X,
} from 'lucide-react';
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
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportMenuPos, setExportMenuPos] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 16,
    width: 300,
  });
  const exportBtnRef = useRef<HTMLButtonElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);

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

  // Viewport-aware Export dropdown positioning + outside click & Escape close
  const updateExportMenuPosition = useCallback(() => {
    const btn = exportBtnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const padding = 16;
    const menuWidth = Math.min(304, Math.max(240, window.innerWidth - padding * 2));
    let left = rect.right - menuWidth;
    if (left < padding) left = padding;
    if (left + menuWidth > window.innerWidth - padding) {
      left = Math.max(padding, window.innerWidth - menuWidth - padding);
    }

    const estimatedHeight = Math.min(460, window.innerHeight * 0.75);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    let top = rect.bottom + 6;
    if (spaceBelow < 240 && spaceAbove > spaceBelow) {
      top = Math.max(12, rect.top - estimatedHeight - 6);
    }

    setExportMenuPos({ top, left, width: menuWidth });
  }, []);

  useEffect(() => {
    if (!exportMenuOpen) return;
    updateExportMenuPosition();

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        exportMenuRef.current &&
        !exportMenuRef.current.contains(target) &&
        exportBtnRef.current &&
        !exportBtnRef.current.contains(target)
      ) {
        setExportMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExportMenuOpen(false);
      }
    };
    const onReposition = () => updateExportMenuPosition();

    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [exportMenuOpen, updateExportMenuPosition]);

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

  // Admin onay havuzu: Kurucu tüm talepleri görür; Tam Yetkili add_admin ve (Standart admin için) remove_admin görür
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
    setExportMenuOpen(false);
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

  const tabBtnCls = (tab: AdminTab) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
      activeTab === tab
        ? 'bg-slate-900 text-white dark:bg-sky-600'
        : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
    }`;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950">
      <Navbar
        pendingCount={totalPendingBadgeCount}
        onOpenNotifications={() => setDrawerOpen(true)}
        onOpenPreviewPicker={() => setPreviewPickerOpen(true)}
      />

      <main className="flex-1 w-full mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-5">
        {/* 1 Haziran Dönem Geçişi Bildirim Çubuğu (Yalnızca Kurucu & Tam Yetkili) */}
        {isJuneTransitionReady && activeTerm && canExportAndDrive && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-200">
            <div className="flex items-center gap-2.5">
              <CalendarArrowUp className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                Yeni döneme (<strong>{getSuggestedNextTermLabel(activeTerm)}</strong>) geçiş hazır. Aktif dönem:{' '}
                <strong>{activeTerm.label}</strong>.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTermTransitionOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 cursor-pointer"
            >
              <CalendarArrowUp className="h-3.5 w-3.5" />
              Yeni Döneme Geç
            </button>
          </div>
        )}

        {/* Tam Yetkili Süper Admin Dışa Aktar Hata Bildirim Çubuğu */}
        {exportErrorReport && canReportErrorToFounder && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200">
            <div className="min-w-0 flex-1">
              <span className="font-semibold">{exportErrorReport.payload.operation} hatası:</span>{' '}
              {exportErrorReport.payload.errorMessage}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={exportErrorReport.reported}
                onClick={() => setExportReportModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-60 cursor-pointer"
              >
                {exportErrorReport.reported ? 'Kurucu Admine İletildi ✓' : 'Hatayı Kurucu Admine İlet'}
              </button>
              <button
                type="button"
                onClick={() => setExportErrorReport(null)}
                aria-label="Hata bildirimini kapat"
                className="rounded-md p-1 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-900/50 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Süper Admin Üst Sekme Çubuğu */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
          <nav className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => setActiveTab('overview')} className={tabBtnCls('overview')}>
              <LayoutList className="h-4 w-4" />
              Genel Özet ({teams.length})
            </button>
            <button type="button" onClick={() => setActiveTab('teams')} className={tabBtnCls('teams')}>
              <Users className="h-4 w-4" />
              Takımlar &amp; Üyeler
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('former_members')}
              className={tabBtnCls('former_members')}
            >
              <Archive className="h-4 w-4" />
              Eski Üyeler ({formerMembers.length})
            </button>
            <button type="button" onClick={() => setActiveTab('messages')} className={tabBtnCls('messages')}>
              <MessageSquare className="h-4 w-4" />
              Mesajlar
              {totalUnreadMessages > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1.5 text-[11px] font-bold text-white">
                  {totalUnreadMessages}
                </span>
              )}
            </button>
            <button type="button" onClick={() => setActiveTab('notes')} className={tabBtnCls('notes')}>
              <StickyNote className="h-4 w-4" />
              Kulüp Notları ({clubNotes.length})
            </button>
            <button type="button" onClick={() => setActiveTab('terms')} className={tabBtnCls('terms')}>
              <CalendarClock className="h-4 w-4" />
              Dönem Geçmişi
              {activeTerm && (
                <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800 dark:bg-sky-900/60 dark:text-sky-200">
                  {activeTerm.label}
                </span>
              )}
            </button>
            <button type="button" onClick={() => setActiveTab('admins')} className={tabBtnCls('admins')}>
              <Shield className="h-4 w-4" />
              Admin Yönetimi ({superAdmins.length})
            </button>
          </nav>

          {(activeTab === 'overview' || activeTab === 'teams') && (
            <div className="flex flex-wrap items-center gap-2">
              {canExportAndDrive && (
                <>
                  {/* Dışa Aktar Menüsü (Viewport-aware Fixed Portal) */}
                  <div className="relative">
                    <button
                      ref={exportBtnRef}
                      type="button"
                      onClick={() => setExportMenuOpen((v) => !v)}
                      aria-expanded={exportMenuOpen}
                      aria-haspopup="menu"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Download className="h-4 w-4" />
                      Dışa Aktar
                    </button>

                    {exportMenuOpen &&
                      createPortal(
                        <div
                          ref={exportMenuRef}
                          role="menu"
                          style={{
                            position: 'fixed',
                            top: exportMenuPos.top,
                            left: exportMenuPos.left,
                            width: exportMenuPos.width,
                          }}
                          className="z-50 max-h-[75vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
                        >
                          <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase text-slate-400">
                            PDF Raporları (T.C. Hariç)
                          </div>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() =>
                              void runExport(
                                () => downloadSummaryPdf(teams, allMembers, activeTerm?.label),
                                'Tüm Takımlar Özet PDF',
                              )
                            }
                            className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs leading-snug whitespace-normal text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <FileText className="mt-0.5 h-3.5 w-3.5 text-rose-500 shrink-0" />
                            <span>Tüm Takımlar Özet Raporu (PDF)</span>
                          </button>
                          {selectedTeam && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() =>
                                void runExport(
                                  () =>
                                    downloadTeamDetailedPdf(teams, allMembers, selectedTeam, activeTerm?.label),
                                  `${selectedTeam.name} Detaylı PDF`,
                                )
                              }
                              className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs leading-snug whitespace-normal text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <FileText className="mt-0.5 h-3.5 w-3.5 text-rose-500 shrink-0" />
                              <span>Seçili Takım Üye &amp; İSG ({selectedTeam.name}) (PDF)</span>
                            </button>
                          )}
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() =>
                              void runExport(
                                () => downloadTeamDetailedPdf(teams, allMembers, undefined, activeTerm?.label),
                                'Tüm Takımlar Sayfa Sayfa PDF',
                              )
                            }
                            className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs leading-snug whitespace-normal text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <FileText className="mt-0.5 h-3.5 w-3.5 text-rose-500 shrink-0" />
                            <span>Tüm Takımlar Sayfa Sayfa Liste (PDF)</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() =>
                              void runExport(
                                () => downloadMissingIsgPdf(teams, allMembers, activeTerm?.label),
                                'İSG Eksik Üyeler PDF',
                              )
                            }
                            className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs leading-snug whitespace-normal text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <FileText className="mt-0.5 h-3.5 w-3.5 text-rose-500 shrink-0" />
                            <span>İSG Eksik Olan Üyeler Raporu (PDF)</span>
                          </button>

                          <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                          <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase text-slate-400">
                            Excel (.xlsx — T.C. Dahil)
                          </div>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() =>
                              void runExport(() => downloadSummaryExcel(teams, allMembers), 'Tüm Takımlar Özet Excel')
                            }
                            className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs leading-snug whitespace-normal text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <FileSpreadsheet className="mt-0.5 h-3.5 w-3.5 text-emerald-600 shrink-0" />
                            <span>Tüm Takımlar Özet Raporu (.xlsx)</span>
                          </button>
                          {selectedTeam && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() =>
                                void runExport(
                                  () => downloadTeamDetailedExcel(teams, allMembers, selectedTeam),
                                  `${selectedTeam.name} Detaylı Excel`,
                                )
                              }
                              className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs leading-snug whitespace-normal text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <FileSpreadsheet className="mt-0.5 h-3.5 w-3.5 text-emerald-600 shrink-0" />
                              <span>Seçili Takım Üye &amp; İSG ({selectedTeam.name}) (.xlsx)</span>
                            </button>
                          )}
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() =>
                              void runExport(
                                () => downloadTeamDetailedExcel(teams, allMembers),
                                'Tüm Takımlar Detaylı Excel',
                              )
                            }
                            className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs leading-snug whitespace-normal text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <FileSpreadsheet className="mt-0.5 h-3.5 w-3.5 text-emerald-600 shrink-0" />
                            <span>Tüm Takımlar Detaylı Liste (.xlsx)</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() =>
                              void runExport(() => downloadMissingIsgExcel(teams, allMembers), 'İSG Eksik Üyeler Excel')
                            }
                            className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs leading-snug whitespace-normal text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <FileSpreadsheet className="mt-0.5 h-3.5 w-3.5 text-emerald-600 shrink-0" />
                            <span>İSG Eksik Olan Üyeler Raporu (.xlsx)</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() =>
                              void runExport(
                                () => downloadFormerMembersExcel(formerMembers, activeTerm?.label),
                                'Eski Üyeler Excel',
                              )
                            }
                            className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs leading-snug whitespace-normal text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <FileSpreadsheet className="mt-0.5 h-3.5 w-3.5 text-emerald-600 shrink-0" />
                            <span>Eski Üyeler Arşivi (eski_uyeler_tumdonem.xlsx)</span>
                          </button>
                        </div>,
                        document.body,
                      )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setDriveModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-900/60 cursor-pointer"
                  >
                    <CloudUpload className="h-4 w-4" />
                    Drive Güncelle
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setTeamModal({ mode: 'create' })}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Yeni Takım
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            Veriler yükleniyor...
          </div>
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
          <div className="space-y-4">
            {/* Arama & Filtre Çubuğu (Hem Genel Özet hem Takımlar & Üyeler için ortak) */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2 relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={canViewTcNo ? 'Takım, kategori, üye veya T.C. ara...' : 'Takım, kategori veya üye ara...'}
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | TeamStatus)}
                aria-label="Durum Filtresi"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="ALL">Tüm Durumlar</option>
                {TEAM_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Kategori Filtresi"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="ALL">Tüm Kategoriler</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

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
              /* Ana Master-Detail Alanı */
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Sol: Takım Listesi */}
                <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
                  <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    Takımlar ({filteredTeams.length})
                  </div>
                  {filteredTeams.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">Filtreye uygun takım bulunamadı.</div>
                  ) : (
                    <ul className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[65vh] overflow-y-auto">
                      {filteredTeams.map((team) => {
                        const tMembers = allMembers.filter((m) => m.team_id === team.id);
                        const isgOk = tMembers.filter((m) => m.isg_status).length;
                        const isSelected = team.id === selectedTeamId;
                        const hasPending = pendingTeamIds.has(team.id);

                        return (
                          <li key={team.id}>
                            <button
                              type="button"
                              onClick={() => setSelectedTeamId(team.id)}
                              className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-sky-50/80 border-l-4 border-sky-600 dark:bg-sky-950/40 dark:border-sky-400'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                                  {team.name}
                                </span>
                                <TeamStatusBadge status={team.status} />
                              </div>
                              <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                                <span className="truncate">{team.category || 'Kategori belirtilmemiş'}</span>
                                <span className="shrink-0">
                                  {tMembers.length} üye • İSG {isgOk}/{tMembers.length}
                                </span>
                              </div>
                              {hasPending && (
                                <span className="mt-1.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/60 dark:text-amber-300">
                                  Onay bekleyen talep var
                                </span>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Sağ: Seçili Takım Detayı ve Üye CRUD */}
                <div className="lg:col-span-8 space-y-4">
                  {selectedTeam ? (
                    <>
                      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            {isEditingTeamName ? (
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <input
                                    type="text"
                                    autoFocus
                                    disabled={savingInlineName}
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
                                    aria-label="Takım adını düzenle"
                                    className={`rounded-lg border bg-white px-2.5 py-1 text-base font-bold text-slate-900 focus:outline-none focus:ring-1 dark:bg-slate-950 dark:text-white ${
                                      inlineNameError
                                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500'
                                        : 'border-sky-400 focus:border-sky-500 focus:ring-sky-500 dark:border-sky-600'
                                    }`}
                                  />
                                  <button
                                    type="button"
                                    disabled={savingInlineName}
                                    onClick={() => void confirmAdminInlineRename()}
                                    title="Onayla"
                                    aria-label="Takım adını onayla"
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                                  >
                                    <Check className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingInlineName}
                                    onClick={() => {
                                      setIsEditingTeamName(false);
                                      setInlineNameError(null);
                                    }}
                                    title="Vazgeç"
                                    aria-label="Düzenlemeden vazgeç"
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 cursor-pointer"
                                  >
                                    <X className="h-4 w-4" />
                                  </button>
                                  <TeamStatusBadge status={selectedTeam.status} />
                                </div>
                                {inlineNameError && (
                                  <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                                    {inlineNameError}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-2">
                                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                                  {selectedTeam.name}
                                </h2>
                                <button
                                  type="button"
                                  onClick={startAdminInlineRename}
                                  title="Takım adını düzenle"
                                  aria-label="Takım adını düzenle"
                                  className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <TeamStatusBadge status={selectedTeam.status} />
                              </div>
                            )}
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              {selectedTeam.category || 'Kategori belirtilmemiş'}
                              {selectedTeam.drive_file_name && ` • Drive: ${selectedTeam.drive_file_name}`}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setTeamModal({ mode: 'edit', team: selectedTeam })}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Düzenle
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ kind: 'team', team: selectedTeam })}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/50 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Sil
                            </button>
                          </div>
                        </div>

                        {selectedTeam.contact_note && (
                          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                            <span className="font-semibold">İletişim / Durum Notu:</span> {selectedTeam.contact_note}
                          </p>
                        )}
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                          <div className="text-sm font-semibold text-slate-900 dark:text-white">
                            Üyeler ({selectedTeamMembers.length}) • Kaptan ({selectedTeamCaptainCount}/2)
                          </div>
                          <button
                            type="button"
                            onClick={() => setMemberModal({ mode: 'create', teamId: selectedTeam.id })}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Üye Ekle
                          </button>
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-sm">
                            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                              <tr>
                                <th className="px-4 py-3">Ad-Soyad</th>
                                <th className="px-4 py-3">Görev</th>
                                <th className="px-4 py-3">İletişim</th>
                                <th className="px-4 py-3">Öğrenci / Bölüm</th>
                                {canViewTcNo && <th className="px-4 py-3">T.C. Kimlik No</th>}
                                <th className="px-4 py-3">İSG Durumu</th>
                                <th className="px-4 py-3 text-right">İşlem</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                              {selectedTeamMembers.map((m) => (
                                <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                                    {m.full_name}
                                  </td>
                                  <td className="px-4 py-3 whitespace-nowrap">
                                    <RoleBadge role={m.role} />
                                  </td>
                                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                                    <div className="flex flex-col gap-0.5">
                                      <div>{m.phone || '—'}</div>
                                      <MemberEmailCell
                                        email={m.email}
                                        secondaryEmail={m.secondary_email}
                                        muted
                                      />
                                    </div>
                                  </td>
                                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                                    <div>{m.student_no || '—'}</div>
                                    <div className="text-slate-400">{m.department || ''}</div>
                                  </td>
                                  {canViewTcNo && (
                                    <td className="px-4 py-3 text-xs font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                      {m.tc_no || '—'}
                                    </td>
                                  )}
                                  <td className="px-4 py-3 whitespace-nowrap">
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => void handleToggleIsg(m)}
                                        title="İSG durumunu değiştir"
                                        className="cursor-pointer"
                                      >
                                        <IsgBadge status={m.isg_status} />
                                      </button>
                                      {m.isg_form_link && (
                                        <a
                                          href={m.isg_form_link}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="inline-flex items-center gap-0.5 text-xs text-sky-600 hover:underline dark:text-sky-400"
                                        >
                                          Form <ExternalLink className="h-3 w-3" />
                                        </a>
                                      )}
                                    </div>
                                  </td>
                                  <td className="px-4 py-3 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => setMemberModal({ mode: 'edit', member: m })}
                                        className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                                        title="Düzenle"
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setDeleteTarget({
                                            kind: 'member',
                                            member: m,
                                            teamName: selectedTeam.name,
                                          })
                                        }
                                        className="rounded p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                                        title="Sil"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                              {selectedTeamMembers.length === 0 && (
                                <tr>
                                  <td colSpan={canViewTcNo ? 7 : 6} className="px-4 py-8 text-center text-sm text-slate-500">
                                    Bu takımda henüz üye yok.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                      Detaylarını görmek için soldan bir takım seçin veya yeni takım oluşturun.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </main>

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
    </div>
  );
}
