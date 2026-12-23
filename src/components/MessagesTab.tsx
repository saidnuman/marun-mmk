import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Crown,
  Eraser,
  Eye,
  Inbox,
  Lock,
  MessageSquare,
  MessageSquarePlus,
  Search,
  Send,
  Shield,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  PREVIEW_SIMULATED_TOAST,
  clearConversationForMe,
  deleteErrorFeedbackReport,
  deleteOwnMessage,
  fetchConversationMessages,
  fetchErrorFeedbackReports,
  fetchMessageableContacts,
  fetchMyConversations,
  founderDeleteConversation,
  markConversationRead,
  sendConversationMessage,
  startOrGetDirectConversation,
  updateErrorFeedbackReportStatus,
} from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import type {
  ChatMessage,
  ConversationSummary,
  ErrorFeedbackReport,
  MessageableContact,
} from '../types/database';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

interface MessagesTabProps {
  /** Incremented by parent's single Realtime channel whenever messages/conversations/reports change */
  realtimeSignal?: number;
  /** Callback to refresh parent's unread badge count */
  onUnreadChange?: () => void;
}

type GroupKey =
  | 'management'
  | 'team_channels'
  | 'captains_members'
  | 'captains'
  | 'members'
  | 'archive';

interface SidebarGroup {
  key: GroupKey;
  label: string;
  items: ConversationSummary[];
}

const ADMIN_ROLE_LABELS = new Set([
  'Kurucu Süper Admin',
  'Tam Yetkili Süper Admin',
  'Standart Süper Admin',
]);

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    return sameDay
      ? d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit' });
  } catch {
    return '';
  }
}

function getConversationTitle(conv: ConversationSummary): string {
  if (conv.type === 'super_admin_group') return 'Süper Admin Ortak Grubu';
  if (conv.type === 'team_group') return conv.team_name ? `${conv.team_name} Ortak Grubu` : 'Takım Ortak Grubu';
  return conv.other_name || conv.other_email || 'Birebir Sohbet';
}

function getConversationSubtitle(conv: ConversationSummary): string {
  if (conv.type === 'super_admin_group') return `Yönetim Kanalı • ${conv.participant_count} yönetici`;
  if (conv.type === 'team_group') return `Takım Kanalı • ${conv.participant_count} katılımcı`;
  const parts: string[] = [];
  if (conv.other_role) parts.push(conv.other_role);
  if (conv.team_name) parts.push(conv.team_name);
  return parts.join(' • ') || conv.other_email || '';
}

export function MessagesTab({ realtimeSignal = 0, onUnreadChange }: MessagesTabProps) {
  const { profile, realProfile, isPreviewMode, previewTarget } = useAuth();
  const { showToast } = useToast();

  const isRealFounder = Boolean(realProfile?.is_founder);
  const isEffectiveFounder = Boolean(profile?.is_founder) && !isPreviewMode;
  const isBlockedInPreview = isPreviewMode && !isRealFounder;
  const isReadOnlyPreview = isPreviewMode && isRealFounder;
  const previewEmail = isReadOnlyPreview ? (previewTarget?.email || null) : null;

  const effectiveTier = useMemo<'founder' | 'full_admin' | 'standard_admin' | 'captain' | 'member'>(() => {
    if (profile?.role === 'super_admin') {
      if (profile.is_founder) return 'founder';
      if (profile.can_manage_admins) return 'full_admin';
      return 'standard_admin';
    }
    if (profile?.role === 'captain') return 'captain';
    return 'member';
  }, [profile]);

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [selectedView, setSelectedView] = useState<'reports' | string>('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  // Messages state (keyset pagination: 30 per page)
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);

  // Founder Error & Feedback Reports state
  const [reports, setReports] = useState<ErrorFeedbackReport[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);
  const [reportFilter, setReportFilter] = useState<'all' | 'unresolved' | 'system_error' | 'user_feedback'>('all');

  // "+ Yeni Mesaj" modal state
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [contacts, setContacts] = useState<MessageableContact[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [contactSearch, setContactSearch] = useState('');
  const [startingChatEmail, setStartingChatEmail] = useState<string | null>(null);

  // Confirm delete modals
  const [confirmClearConv, setConfirmClearConv] = useState<ConversationSummary | null>(null);
  const [confirmPermanentDeleteConv, setConfirmPermanentDeleteConv] = useState<ConversationSummary | null>(null);
  const [confirmDeleteReport, setConfirmDeleteReport] = useState<ErrorFeedbackReport | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const shouldScrollToBottomRef = useRef(true);

  const myEmailLower = useMemo(
    () => (previewEmail ?? profile?.email ?? '').trim().toLowerCase(),
    [previewEmail, profile?.email],
  );

  const loadConversations = useCallback(async () => {
    if (isBlockedInPreview) {
      setConversations([]);
      setLoadingConvs(false);
      return;
    }
    if (isReadOnlyPreview && !previewEmail) {
      setConversations([]);
      setLoadingConvs(false);
      return;
    }
    try {
      const list = await fetchMyConversations(previewEmail);
      setConversations(list);
      setSelectedView((prev) => {
        if (prev === 'reports' && isEffectiveFounder) return prev;
        if (prev && list.some((c) => c.id === prev)) return prev;
        if (isEffectiveFounder && list.length === 0) return 'reports';
        return list[0]?.id ?? (isEffectiveFounder ? 'reports' : '');
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sohbet listesi yüklenemedi.', 'error');
    } finally {
      setLoadingConvs(false);
    }
  }, [isBlockedInPreview, isReadOnlyPreview, previewEmail, isEffectiveFounder, showToast]);

  const loadReports = useCallback(async () => {
    if (!isEffectiveFounder) {
      setReports([]);
      return;
    }
    try {
      setLoadingReports(true);
      const list = await fetchErrorFeedbackReports();
      setReports(list);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Hata ve geri bildirimler yüklenemedi.', 'error');
    } finally {
      setLoadingReports(false);
    }
  }, [isEffectiveFounder, showToast]);

  useEffect(() => {
    void loadConversations();
    if (isEffectiveFounder) {
      void loadReports();
    }
  }, [loadConversations, loadReports, isEffectiveFounder, realtimeSignal]);

  const selectedConversation = useMemo(
    () => (selectedView && selectedView !== 'reports' ? conversations.find((c) => c.id === selectedView) ?? null : null),
    [conversations, selectedView],
  );

  const loadMessagesForSelected = useCallback(
    async (convId: string, silent = false) => {
      if (!convId || isBlockedInPreview) return;
      try {
        if (!silent) setLoadingMsgs(true);
        const res = await fetchConversationMessages(convId, {
          limit: 30,
          previewEmail,
        });
        shouldScrollToBottomRef.current = !silent;
        setMessages(res.messages);
        setHasMore(res.hasMore);

        if (!isReadOnlyPreview) {
          await markConversationRead(convId).catch(() => {});
          setConversations((prev) =>
            prev.map((c) => (c.id === convId ? { ...c, unread_count: 0 } : c)),
          );
          onUnreadChange?.();
        }
      } catch (err) {
        if (!silent) {
          showToast(err instanceof Error ? err.message : 'Mesajlar yüklenemedi.', 'error');
        }
      } finally {
        if (!silent) setLoadingMsgs(false);
      }
    },
    [isBlockedInPreview, previewEmail, isReadOnlyPreview, onUnreadChange, showToast],
  );

  useEffect(() => {
    if (selectedView && selectedView !== 'reports') {
      void loadMessagesForSelected(selectedView, false);
    } else {
      setMessages([]);
      setHasMore(false);
    }
  }, [selectedView, loadMessagesForSelected]);

  // Refresh active chat messages quietly on realtime signal
  useEffect(() => {
    if (realtimeSignal > 0 && selectedView && selectedView !== 'reports') {
      void loadMessagesForSelected(selectedView, true);
    }
  }, [realtimeSignal, selectedView, loadMessagesForSelected]);

  useEffect(() => {
    if (shouldScrollToBottomRef.current && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  const handleLoadOlder = async () => {
    if (!selectedConversation || !hasMore || loadingOlder || messages.length === 0) return;
    try {
      setLoadingOlder(true);
      const oldestCreatedAt = messages[0].created_at;
      const res = await fetchConversationMessages(selectedConversation.id, {
        before: oldestCreatedAt,
        limit: 30,
        previewEmail,
      });
      shouldScrollToBottomRef.current = false;
      setMessages((prev) => [...res.messages, ...prev]);
      setHasMore(res.hasMore);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Eski mesajlar yüklenemedi.', 'error');
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConversation || selectedConversation.is_archived || sending) return;
    const text = draftText.trim();
    if (!text) return;

    if (isPreviewMode) {
      setDraftText('');
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      return;
    }

    try {
      setSending(true);
      const sent = await sendConversationMessage(selectedConversation.id, text);
      setDraftText('');
      shouldScrollToBottomRef.current = true;
      setMessages((prev) => [...prev, sent]);
      setConversations((prev) =>
        prev
          .map((c) =>
            c.id === selectedConversation.id
              ? {
                  ...c,
                  last_message_at: sent.created_at,
                  last_message_preview: sent.content.slice(0, 80),
                  unread_count: 0,
                }
              : c,
          )
          .sort((a, b) => {
            if (a.is_archived !== b.is_archived) return a.is_archived ? 1 : -1;
            return new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime();
          }),
      );
      onUnreadChange?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Mesaj gönderilemedi.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteOwnMessage = async (msgId: string) => {
    if (isPreviewMode) {
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      return;
    }
    try {
      await deleteOwnMessage(msgId);
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, content: '', is_deleted: true } : m)),
      );
      void loadConversations();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Mesaj silinemedi.', 'error');
    }
  };

  const handleConfirmClearForMe = async (conv: ConversationSummary) => {
    if (isPreviewMode) {
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      return;
    }
    try {
      await clearConversationForMe(conv.id);
      setMessages([]);
      setHasMore(false);
      showToast('Sohbet geçmişi yalnızca sizin ekranınızdan temizlendi.', 'success');
      await loadConversations();
      onUnreadChange?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sohbet temizlenemedi.', 'error');
    }
  };

  const handleConfirmPermanentDelete = async (conv: ConversationSummary) => {
    if (!isEffectiveFounder) return;
    try {
      await founderDeleteConversation(conv.id);
      showToast('Sohbet veritabanından kalıcı olarak silindi.', 'success');
      setSelectedView('');
      setMessages([]);
      await loadConversations();
      onUnreadChange?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sohbet kalıcı olarak silinemedi.', 'error');
    }
  };

  const openNewChatModal = async () => {
    if (isPreviewMode) {
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      return;
    }
    setNewChatOpen(true);
    setContactSearch('');
    try {
      setLoadingContacts(true);
      const list = await fetchMessageableContacts();
      setContacts(list);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Alıcı listesi yüklenemedi.', 'error');
    } finally {
      setLoadingContacts(false);
    }
  };

  const handleStartDirectChat = async (targetEmail: string, teamId?: string | null) => {
    if (isPreviewMode) {
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      return;
    }
    try {
      setStartingChatEmail(targetEmail);
      const convId = await startOrGetDirectConversation(targetEmail, teamId);
      setNewChatOpen(false);
      await loadConversations();
      setSelectedView(convId);
      onUnreadChange?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sohbet başlatılamadı.', 'error');
    } finally {
      setStartingChatEmail(null);
    }
  };

  const handleToggleReportResolved = async (report: ErrorFeedbackReport) => {
    if (!isEffectiveFounder) return;
    try {
      const nextResolved = !report.is_resolved;
      await updateErrorFeedbackReportStatus(report.id, {
        is_read: true,
        is_resolved: nextResolved,
      });
      setReports((prev) =>
        prev.map((r) =>
          r.id === report.id ? { ...r, is_read: true, is_resolved: nextResolved } : r,
        ),
      );
      onUnreadChange?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Durum güncellenemedi.', 'error');
    }
  };

  const handleDeleteReport = async (report: ErrorFeedbackReport) => {
    if (!isEffectiveFounder) return;
    try {
      await deleteErrorFeedbackReport(report.id);
      setReports((prev) => prev.filter((r) => r.id !== report.id));
      showToast('Bildirim kaydı veritabanından kalıcı olarak silindi.', 'success');
      onUnreadChange?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bildirim silinemedi.', 'error');
    }
  };

  // Group conversations cleanly by user's role (Section 2E)
  const sidebarGroups = useMemo<SidebarGroup[]>(() => {
    const active = conversations.filter((c) => !c.is_archived);
    const archived = conversations.filter((c) => c.is_archived);

    const isAdminDirect = (c: ConversationSummary) =>
      c.type === 'direct' && ADMIN_ROLE_LABELS.has(c.other_role ?? '');
    const isCaptainDirect = (c: ConversationSummary) =>
      c.type === 'direct' && c.other_role === 'Takım Kaptanı';
    const isMemberDirect = (c: ConversationSummary) =>
      c.type === 'direct' && !isAdminDirect(c) && !isCaptainDirect(c);

    const groups: SidebarGroup[] = [];

    if (effectiveTier === 'founder' || effectiveTier === 'full_admin') {
      groups.push({
        key: 'management',
        label: 'Yönetim',
        items: active.filter((c) => c.type === 'super_admin_group' || isAdminDirect(c)),
      });
      groups.push({
        key: 'team_channels',
        label: 'Takım Kanalları',
        items: active.filter((c) => c.type === 'team_group'),
      });
      groups.push({
        key: 'captains_members',
        label: 'Kaptanlar & Üyeler',
        items: active.filter((c) => c.type === 'direct' && !isAdminDirect(c)),
      });
    } else if (effectiveTier === 'standard_admin') {
      groups.push({
        key: 'management',
        label: 'Yönetim',
        items: active.filter((c) => c.type === 'super_admin_group' || isAdminDirect(c)),
      });
      groups.push({
        key: 'captains',
        label: 'Takım Kaptanları',
        items: active.filter((c) => c.type === 'direct' && !isAdminDirect(c)),
      });
    } else if (effectiveTier === 'captain') {
      groups.push({
        key: 'team_channels',
        label: 'Takım Kanallarım',
        items: active.filter((c) => c.type === 'team_group'),
      });
      groups.push({
        key: 'management',
        label: 'Yönetim (Süper Adminler)',
        items: active.filter(isAdminDirect),
      });
      groups.push({
        key: 'members',
        label: 'Takım Üyelerim',
        items: active.filter((c) => c.type === 'direct' && !isAdminDirect(c)),
      });
    } else {
      // Normal Member
      groups.push({
        key: 'team_channels',
        label: 'Takım Kanallarım',
        items: active.filter((c) => c.type === 'team_group'),
      });
      groups.push({
        key: 'captains',
        label: 'Takım Kaptanlarım',
        items: active.filter((c) => isCaptainDirect(c) || isMemberDirect(c)),
      });
      groups.push({
        key: 'management',
        label: 'Yönetim (Kurucu & Tam Yetkili)',
        items: active.filter(isAdminDirect),
      });
    }

    groups.push({
      key: 'archive',
      label: 'Arşiv',
      items: archived,
    });

    // Empty groups do not clutter the sidebar
    return groups.filter((g) => g.items.length > 0);
  }, [conversations, effectiveTier]);

  const unreadReportsCount = useMemo(
    () => reports.filter((r) => !r.is_resolved).length,
    [reports],
  );

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      if (reportFilter === 'unresolved') return !r.is_resolved;
      if (reportFilter === 'system_error') return r.report_type === 'system_error';
      if (reportFilter === 'user_feedback') return r.report_type === 'user_feedback';
      return true;
    });
  }, [reports, reportFilter]);

  const groupedContacts = useMemo(() => {
    const q = contactSearch.trim().toLocaleLowerCase('tr');
    const filtered = contacts.filter((c) => {
      if (!q) return true;
      return (
        c.full_name.toLocaleLowerCase('tr').includes(q) ||
        c.email.toLocaleLowerCase('tr').includes(q) ||
        c.role_label.toLocaleLowerCase('tr').includes(q) ||
        (c.team_name ?? '').toLocaleLowerCase('tr').includes(q)
      );
    });
    return {
      admins: filtered.filter((c) => c.role_group === 'admin'),
      captains: filtered.filter((c) => c.role_group === 'captain'),
      members: filtered.filter((c) => c.role_group === 'member'),
    };
  }, [contacts, contactSearch]);

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (isBlockedInPreview) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <Lock className="mx-auto h-8 w-8 text-slate-400 mb-3" />
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Önizleme Modunda Mesaj Kutusu Gizlidir
        </h3>
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          Kişisel mesajlaşma gizliliği gereği, Gözüyle Gör modunda başka bir kullanıcının mesaj kutusunu yalnızca
          Kurucu Süper Admin salt-okunur olarak inceleyebilir.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {isReadOnlyPreview && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-200">
          <Eye className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            <strong>Kurucu Salt-Okunur Önizleme:</strong> {previewTarget?.fullName} kullanıcısının mesaj kutusunu
            inceliyorsunuz. Mesaj gönderme, okundu işaretleme ve temizleme devre dışıdır.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch min-h-[540px]">
        {/* Sol: Gruplu Sohbet Listesi */}
        <aside className="lg:col-span-4 flex flex-col rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden max-h-[72vh]">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Mesajlar</h2>
            </div>
            {!isReadOnlyPreview && (
              <button
                type="button"
                onClick={() => void openNewChatModal()}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
                Yeni Mesaj
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
            {/* Kurucu Admin Özel Kutu: Hata & Geri Bildirimler */}
            {isEffectiveFounder && (
              <div className="p-2">
                <button
                  type="button"
                  onClick={() => setSelectedView('reports')}
                  className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    selectedView === 'reports'
                      ? 'bg-amber-50 border border-amber-300 text-amber-950 dark:bg-amber-950/50 dark:border-amber-700 dark:text-amber-100'
                      : 'hover:bg-slate-50 text-slate-800 dark:text-slate-200 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Inbox className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">Hata &amp; Geri Bildirimler</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        Tek yönlü Kurucu bildirim kutusu
                      </div>
                    </div>
                  </div>
                  {unreadReportsCount > 0 && (
                    <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1.5 text-[11px] font-bold text-white shrink-0">
                      {unreadReportsCount}
                    </span>
                  )}
                </button>
              </div>
            )}

            {loadingConvs ? (
              <div className="p-6 text-center text-xs text-slate-500">Sohbetler yükleniyor...</div>
            ) : sidebarGroups.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
                <p>Henüz aktif bir sohbetiniz yok.</p>
                {!isReadOnlyPreview && (
                  <button
                    type="button"
                    onClick={() => void openNewChatModal()}
                    className="inline-flex items-center gap-1 text-sky-600 hover:underline dark:text-sky-400 font-medium cursor-pointer"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5" />
                    Yeni sohbet başlat
                  </button>
                )}
              </div>
            ) : (
              sidebarGroups.map((group) => {
                const isCollapsed = Boolean(collapsedGroups[group.key]);
                const groupUnread = group.items.reduce((s, c) => s + (c.unread_count || 0), 0);

                return (
                  <div key={group.key} className="py-1">
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.key)}
                      className="w-full flex items-center justify-between gap-2 px-3.5 py-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1">
                        {isCollapsed ? (
                          <ChevronRight className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                        {group.label} ({group.items.length})
                      </span>
                      {groupUnread > 0 && (
                        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                          {groupUnread}
                        </span>
                      )}
                    </button>

                    {!isCollapsed && (
                      <ul className="space-y-0.5 px-2 pb-1">
                        {group.items.map((conv) => {
                          const isSelected = selectedView === conv.id;
                          const title = getConversationTitle(conv);

                          return (
                            <li key={conv.id}>
                              <button
                                type="button"
                                onClick={() => setSelectedView(conv.id)}
                                className={`w-full rounded-lg px-3 py-2.5 text-left transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-sky-50 border-l-3 border-sky-600 dark:bg-sky-950/50 dark:border-sky-400'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    {conv.type === 'super_admin_group' ? (
                                      <Crown className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                                    ) : conv.type === 'team_group' ? (
                                      <Users className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                                    ) : conv.is_archived ? (
                                      <Archive className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                    ) : (
                                      <User className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                    )}
                                    <span className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                                      {title}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <span className="text-[10px] text-slate-400">
                                      {formatShortTime(conv.last_message_at)}
                                    </span>
                                    {conv.unread_count > 0 && (
                                      <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                                        {conv.unread_count}
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                                  {conv.last_message_preview ||
                                    (conv.is_archived ? conv.archived_reason || 'Arşivlendi' : 'Henüz mesaj yok')}
                                </p>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Sağ: Sohbet Penceresi veya Kurucu Hata/Geri Bildirim Kutusu */}
        <section className="lg:col-span-8 flex flex-col rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden max-h-[72vh]">
          {selectedView === 'reports' && isEffectiveFounder ? (
            /* KURUCU ADMIN: HATA & GERİ BİLDİRİMLER KUTUSU */
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Inbox className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Hata &amp; Geri Bildirimler ({reports.length})
                  </h3>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: 'all', label: 'Tümü' },
                      { id: 'unresolved', label: `Açık (${unreadReportsCount})` },
                      { id: 'system_error', label: 'Sistem Hatası' },
                      { id: 'user_feedback', label: 'Geri Bildirim' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setReportFilter(f.id)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                        reportFilter === f.id
                          ? 'bg-slate-900 text-white dark:bg-sky-600'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {loadingReports ? (
                  <div className="p-8 text-center text-xs text-slate-500">Bildirimler yükleniyor...</div>
                ) : filteredReports.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    Bu filtrede hata veya geri bildirim kaydı bulunmuyor.
                  </div>
                ) : (
                  filteredReports.map((rep) => (
                    <div
                      key={rep.id}
                      className={`rounded-xl border p-4 space-y-2.5 ${
                        rep.is_resolved
                          ? 'border-slate-200 bg-slate-50/70 opacity-80 dark:border-slate-800 dark:bg-slate-950/40'
                          : 'border-slate-200 bg-white shadow-2xs dark:border-slate-700 dark:bg-slate-900'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {rep.report_type === 'system_error' ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800 dark:bg-rose-900/60 dark:text-rose-200">
                              <AlertTriangle className="h-3 w-3" />
                              Sistem Hatası
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md bg-sky-100 px-2 py-0.5 text-[11px] font-bold text-sky-800 dark:bg-sky-900/60 dark:text-sky-200">
                              <MessageSquare className="h-3 w-3" />
                              Geri Bildirim
                            </span>
                          )}
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {rep.context_page}
                          </span>
                          {rep.is_resolved && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                              <CheckCheck className="h-3 w-3" />
                              Çözüldü
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-400 whitespace-nowrap">
                          {new Date(rep.created_at).toLocaleString('tr-TR')}
                        </span>
                      </div>

                      <div className="text-xs text-slate-700 dark:text-slate-300">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {rep.reporter_name || rep.reporter_email}
                        </span>{' '}
                        <span className="text-slate-500">({rep.reporter_email})</span>
                        {rep.reporter_role && (
                          <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {rep.reporter_role}
                          </span>
                        )}
                      </div>

                      {rep.error_details && (
                        <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-lg border border-rose-200/70 bg-rose-50/60 p-2.5 font-mono text-[11px] text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                          {rep.error_details}
                        </pre>
                      )}

                      {rep.user_note && (
                        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700 whitespace-pre-wrap dark:bg-slate-800/60 dark:text-slate-200">
                          {rep.user_note}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => void handleToggleReportResolved(rep)}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 cursor-pointer"
                        >
                          <CheckCheck className="h-3.5 w-3.5" />
                          {rep.is_resolved ? 'Yeniden Aç' : 'Çözüldü / Okundu İşaretle'}
                        </button>
                        <button
                          type="button"
                          disabled={startingChatEmail === rep.reporter_email}
                          onClick={() => void handleStartDirectChat(rep.reporter_email)}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-50 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 cursor-pointer"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          Kişiye Mesaj At
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteReport(rep)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Kalıcı Sil
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : selectedConversation ? (
            /* AKTİF VEYA ARŞİVLENMİŞ SOHBET EKRANI */
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {getConversationTitle(selectedConversation)}
                    </h3>
                    {selectedConversation.is_archived && (
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        Arşiv
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {getConversationSubtitle(selectedConversation)}
                  </p>
                </div>

                {!isReadOnlyPreview && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmClearConv(selectedConversation)}
                      title="Sohbet geçmişini yalnızca kendi ekranınızdan temizle"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Eraser className="h-3.5 w-3.5" />
                      Benden Temizle
                    </button>
                    {isEffectiveFounder && (
                      <button
                        type="button"
                        onClick={() => setConfirmPermanentDeleteConv(selectedConversation)}
                        title="Kurucu: Sohbeti veritabanından kalıcı olarak sil"
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-[11px] font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Kalıcı Sil
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/40 dark:bg-slate-950/30">
                {hasMore && (
                  <div className="flex justify-center pb-2">
                    <button
                      type="button"
                      disabled={loadingOlder}
                      onClick={() => void handleLoadOlder()}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                    >
                      {loadingOlder ? 'Yükleniyor...' : 'Daha eski mesajları yükle'}
                    </button>
                  </div>
                )}

                {loadingMsgs ? (
                  <div className="p-8 text-center text-xs text-slate-500">Mesajlar yükleniyor...</div>
                ) : messages.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    Bu sohbette henüz mesaj yok. İlk mesajı aşağıdan gönderebilirsiniz.
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.sender_email.toLowerCase() === myEmailLower;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div className="flex items-center gap-1.5 mb-0.5 px-1">
                          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            {isMine ? 'Siz' : msg.sender_name}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {new Date(msg.created_at).toLocaleString('tr-TR', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {isMine && !msg.is_deleted && !isReadOnlyPreview && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteOwnMessage(msg.id)}
                              title="Bu mesajı sil"
                              aria-label="Mesajı sil"
                              className="rounded p-0.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                        <div
                          className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                            msg.is_deleted
                              ? 'border border-dashed border-slate-300 bg-slate-100/70 italic text-slate-500 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-400'
                              : isMine
                                ? 'bg-slate-900 text-white dark:bg-sky-600'
                                : 'border border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                          }`}
                        >
                          {msg.is_deleted ? 'Bu mesaj silindi' : msg.content}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {selectedConversation.is_archived ? (
                <div className="flex items-center justify-center gap-2 border-t border-slate-200 bg-slate-100 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  <Archive className="h-4 w-4 shrink-0" />
                  <span>
                    Bu sohbet arşivlenmiştir (salt okunur)
                    {selectedConversation.archived_reason ? ` — ${selectedConversation.archived_reason}` : ''}
                  </span>
                </div>
              ) : isReadOnlyPreview ? (
                <div className="flex items-center justify-center gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  <Lock className="h-3.5 w-3.5" />
                  <span>Önizleme modunda mesaj gönderilemez.</span>
                </div>
              ) : (
                <form
                  onSubmit={handleSendMessage}
                  className="border-t border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <textarea
                        rows={2}
                        maxLength={1000}
                        value={draftText}
                        onChange={(e) => setDraftText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void handleSendMessage(e);
                          }
                        }}
                        placeholder="Düz metin mesajınızı yazın (maks. 1000 karakter)..."
                        className="w-full resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                      <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                        <span>Enter: Gönder • Shift+Enter: Yeni satır</span>
                        <span>{draftText.length}/1000</span>
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={sending || !draftText.trim()}
                      className="mb-5 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Gönder
                    </button>
                  </div>
                </form>
              )}
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              <MessageSquare className="h-8 w-8 text-slate-300 dark:text-slate-700 mb-2" />
              <p>Görüntülemek için soldan bir sohbet seçin veya yeni mesaj başlatın.</p>
            </div>
          )}
        </section>
      </div>

      {/* "+ Yeni Mesaj" Yetkili Alıcı Seçici Modalı */}
      {newChatOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
          onClick={() => setNewChatOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 overflow-hidden flex flex-col max-h-[80vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <MessageSquarePlus className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Yeni Birebir Mesaj</h3>
              </div>
              <button
                type="button"
                onClick={() => setNewChatOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="border-b border-slate-200 p-3.5 dark:border-slate-800">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  autoFocus
                  value={contactSearch}
                  onChange={(e) => setContactSearch(e.target.value)}
                  placeholder="Ad-soyad, e-posta, rol veya takım ara..."
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-4">
              {loadingContacts ? (
                <div className="p-6 text-center text-xs text-slate-500">Yetkili alıcılar yükleniyor...</div>
              ) : groupedContacts.admins.length === 0 &&
                groupedContacts.captains.length === 0 &&
                groupedContacts.members.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Mesajlaşabileceğiniz uygun kişi bulunamadı.
                </div>
              ) : (
                <>
                  {groupedContacts.admins.length > 0 && (
                    <div className="space-y-1">
                      <div className="px-2 text-[11px] font-bold uppercase text-slate-400">Yönetim</div>
                      {groupedContacts.admins.map((c) => (
                        <button
                          key={`admin-${c.email}`}
                          type="button"
                          disabled={startingChatEmail === c.email}
                          onClick={() => void handleStartDirectChat(c.email, null)}
                          className="w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left hover:bg-sky-50 dark:hover:bg-sky-950/40 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <Shield className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                              <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                {c.full_name}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {c.role_label} • {c.email}
                            </div>
                          </div>
                          <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 shrink-0">
                            Mesaj At
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {groupedContacts.captains.length > 0 && (
                    <div className="space-y-1">
                      <div className="px-2 text-[11px] font-bold uppercase text-slate-400">Takım Kaptanları</div>
                      {groupedContacts.captains.map((c) => (
                        <button
                          key={`cap-${c.email}-${c.team_id ?? ''}`}
                          type="button"
                          disabled={startingChatEmail === c.email}
                          onClick={() => void handleStartDirectChat(c.email, c.team_id)}
                          className="w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left hover:bg-sky-50 dark:hover:bg-sky-950/40 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {c.full_name}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {c.team_name ? `${c.team_name} • ` : ''}
                              {c.email}
                            </div>
                          </div>
                          <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 shrink-0">
                            Mesaj At
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {groupedContacts.members.length > 0 && (
                    <div className="space-y-1">
                      <div className="px-2 text-[11px] font-bold uppercase text-slate-400">Takım Üyeleri</div>
                      {groupedContacts.members.map((c) => (
                        <button
                          key={`mem-${c.email}-${c.team_id ?? ''}`}
                          type="button"
                          disabled={startingChatEmail === c.email}
                          onClick={() => void handleStartDirectChat(c.email, c.team_id)}
                          className="w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left hover:bg-sky-50 dark:hover:bg-sky-950/40 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {c.full_name}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {c.team_name ? `${c.team_name} • ` : ''}
                              {c.role_label} • {c.email}
                            </div>
                          </div>
                          <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 shrink-0">
                            Mesaj At
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Benden Temizle Onay Modalı */}
      {confirmClearConv && (
        <ConfirmDeleteModal
          title="Sohbeti Benden Temizle"
          description={`"${getConversationTitle(confirmClearConv)}" sohbetindeki mevcut mesaj geçmişi yalnızca sizin ekranınızdan temizlenecektir. Karşı taraftaki mesajlar silinmez.`}
          confirmLabel="Evet, Benden Temizle"
          onClose={() => setConfirmClearConv(null)}
          onConfirm={() => handleConfirmClearForMe(confirmClearConv)}
        />
      )}

      {/* Kurucu Kalıcı Sohbet Silme Onay Modalı (Çift Adımlı) */}
      {confirmPermanentDeleteConv && isEffectiveFounder && (
        <ConfirmDeleteModal
          title="Sohbeti Kalıcı Olarak Sil"
          description={`"${getConversationTitle(confirmPermanentDeleteConv)}" sohbeti ve içindeki tüm mesajlar veritabanından kalıcı olarak silinecektir. Bu işlem geri alınamaz.`}
          confirmLabel="Veritabanından Kalıcı Sil"
          requireCheckboxLabel="Evet, bu sohbetin ve tüm mesajların kalıcı olarak silinmesini onaylıyorum."
          onClose={() => setConfirmPermanentDeleteConv(null)}
          onConfirm={() => handleConfirmPermanentDelete(confirmPermanentDeleteConv)}
        />
      )}

      {/* Kurucu Hata/Geri Bildirim Kalıcı Silme Onay Modalı (Çift Adımlı) */}
      {confirmDeleteReport && isEffectiveFounder && (
        <ConfirmDeleteModal
          title="Bildirim Kaydını Kalıcı Sil"
          description={`${confirmDeleteReport.reporter_name || confirmDeleteReport.reporter_email} tarafından gönderilen "${confirmDeleteReport.context_page}" bildirimi veritabanından kalıcı olarak silinecektir.`}
          confirmLabel="Kalıcı Olarak Sil"
          requireCheckboxLabel="Evet, bu hata/geri bildirim kaydını kalıcı olarak silmek istiyorum."
          onClose={() => setConfirmDeleteReport(null)}
          onConfirm={() => handleDeleteReport(confirmDeleteReport)}
        />
      )}
    </div>
  );
}
