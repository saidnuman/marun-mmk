import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Collapse,
  Dialog,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  InputAdornment,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import ArchiveOutlinedIcon from '@mui/icons-material/ArchiveOutlined';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CleaningServicesOutlinedIcon from '@mui/icons-material/CleaningServicesOutlined';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import GroupOutlinedIcon from '@mui/icons-material/GroupOutlined';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import MapsUgcOutlinedIcon from '@mui/icons-material/MapsUgcOutlined';
import PersonOutlineIcon from '@mui/icons-material/PersonOutlined';
import SearchIcon from '@mui/icons-material/Search';
import SendIcon from '@mui/icons-material/Send';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import WorkspacePremiumOutlinedIcon from '@mui/icons-material/WorkspacePremiumOutlined';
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

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [selectedView, setSelectedView] = useState<'reports' | string>('');
  const [mobileShowChat, setMobileShowChat] = useState(false);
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
      setMobileShowChat(false);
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
      setMobileShowChat(true);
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

  const sidebarGroups = useMemo<SidebarGroup[]>(() => {
    const active = conversations.filter((c) => !c.is_archived);
    const archived = conversations.filter((c) => c.is_archived);

    const isAdminDirect = (c: ConversationSummary) =>
      c.type === 'direct' &&
      (ADMIN_ROLE_LABELS.has(c.other_role ?? '') || (c.other_role ?? '').includes('Süper Admin'));

    const groups: SidebarGroup[] = [
      {
        key: 'management',
        label: 'Yönetim',
        items: active.filter((c) => c.type === 'super_admin_group' || isAdminDirect(c)),
      },
      {
        key: 'team_channels',
        label: 'Takım Kanalları',
        items: active.filter((c) => c.type === 'team_group'),
      },
      {
        key: 'captains_members',
        label: 'Takım Kaptanları & Üyeler',
        items: active.filter((c) => c.type === 'direct' && !isAdminDirect(c)),
      },
      {
        key: 'archive',
        label: 'Arşiv',
        items: archived,
      },
    ];

    return groups.filter((g) => g.items.length > 0);
  }, [conversations]);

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
      <Paper sx={{ p: 5, textAlign: 'center' }}>
        <LockOutlinedIcon sx={{ fontSize: 36, color: 'text.disabled', mb: 1.5 }} />
        <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
          Önizleme Modunda Mesaj Kutusu Gizlidir
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75, maxWidth: 440, mx: 'auto' }}>
          Kişisel mesajlaşma gizliliği gereği, Gözüyle Gör modunda başka bir kullanıcının mesaj kutusunu yalnızca
          Kurucu Süper Admin salt-okunur olarak inceleyebilir.
        </Typography>
      </Paper>
    );
  }

  return (
    <Stack spacing={2}>
      {isReadOnlyPreview && (
        <Alert severity="warning" variant="outlined" icon={<VisibilityOutlinedIcon fontSize="small" />}>
          <Typography variant="caption">
            <strong>Kurucu Salt-Okunur Önizleme:</strong> {previewTarget?.fullName} kullanıcısının mesaj kutusunu
            inceliyorsunuz. Mesaj gönderme, okundu işaretleme ve temizleme devre dışıdır.
          </Typography>
        </Alert>
      )}

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', lg: '340px 1fr' },
          gap: 2,
          minHeight: 540,
        }}
      >
        {/* Sol: Gruplu Sohbet Listesi */}
        <Paper
          sx={{
            display: { xs: mobileShowChat ? 'none' : 'flex', lg: 'flex' },
            flexDirection: 'column',
            overflow: 'hidden',
            maxHeight: '72vh',
          }}
        >
          <Stack
            direction="row"
            sx={{ justifyContent: 'space-between', alignItems: 'center', px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider' }}
          >
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <ForumOutlinedIcon color="primary" fontSize="small" />
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                Mesajlar
              </Typography>
            </Stack>
            {!isReadOnlyPreview && (
              <Button
                size="small"
                variant="contained"
                startIcon={<MapsUgcOutlinedIcon fontSize="small" />}
                onClick={() => void openNewChatModal()}
              >
                Yeni Mesaj
              </Button>
            )}
          </Stack>

          <Box sx={{ flex: 1, overflowY: 'auto' }}>
            {/* Kurucu Admin Özel Kutu: Hata & Geri Bildirimler */}
            {isEffectiveFounder && (
              <>
                <Box sx={{ p: 1 }}>
                  <ListItemButton
                    selected={selectedView === 'reports'}
                    onClick={() => {
                      setSelectedView('reports');
                      setMobileShowChat(true);
                    }}
                    sx={{
                      borderRadius: 1,
                      border: 1,
                      borderColor: selectedView === 'reports' ? 'warning.main' : 'divider',
                    }}
                  >
                    <ListItemIcon sx={{ minWidth: 34 }}>
                      <InboxOutlinedIcon color="warning" fontSize="small" />
                    </ListItemIcon>
                    <ListItemText
                      primary={
                        <Typography variant="caption" noWrap sx={{ fontWeight: 700, display: 'block' }}>
                          Hata &amp; Geri Bildirimler
                        </Typography>
                      }
                      secondary={
                        <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontSize: '0.7rem' }}>
                          Tek yönlü Kurucu bildirim kutusu
                        </Typography>
                      }
                    />
                    {unreadReportsCount > 0 && (
                      <Chip
                        label={unreadReportsCount}
                        color="error"
                        size="small"
                        sx={{ height: 20, minWidth: 20, fontSize: '0.7rem', ml: 1 }}
                      />
                    )}
                  </ListItemButton>
                </Box>
                <Divider />
              </>
            )}

            {loadingConvs ? (
              <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center', display: 'block', py: 4 }}>
                Sohbetler yükleniyor...
              </Typography>
            ) : sidebarGroups.length === 0 ? (
              <Stack spacing={1} sx={{ alignItems: 'center', py: 4, px: 2 }}>
                <Typography variant="caption" color="text.secondary">
                  Henüz aktif bir sohbetiniz yok.
                </Typography>
                {!isReadOnlyPreview && (
                  <Button
                    size="small"
                    variant="text"
                    startIcon={<MapsUgcOutlinedIcon fontSize="small" />}
                    onClick={() => void openNewChatModal()}
                  >
                    Yeni sohbet başlat
                  </Button>
                )}
              </Stack>
            ) : (
              <List disablePadding>
                {sidebarGroups.map((group) => {
                  const isCollapsed = Boolean(collapsedGroups[group.key]);
                  const groupUnread = group.items.reduce((s, c) => s + (c.unread_count || 0), 0);

                  return (
                    <Box key={group.key} sx={{ borderBottom: 1, borderColor: 'divider' }}>
                      <ListItemButton
                        dense
                        onClick={() => toggleGroup(group.key)}
                        sx={{ py: 0.75, px: 1.5, bgcolor: 'background.default' }}
                      >
                        <ListItemIcon sx={{ minWidth: 24 }}>
                          {isCollapsed ? (
                            <ChevronRightIcon fontSize="small" color="action" />
                          ) : (
                            <ExpandMoreIcon fontSize="small" color="action" />
                          )}
                        </ListItemIcon>
                        <ListItemText
                          primary={
                            <Typography
                              variant="caption"
                              color="text.secondary"
                              sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em' }}
                            >
                              {group.label} ({group.items.length})
                            </Typography>
                          }
                        />
                        {groupUnread > 0 && (
                          <Chip
                            label={groupUnread}
                            color="error"
                            size="small"
                            sx={{ height: 18, fontSize: '0.66rem' }}
                          />
                        )}
                      </ListItemButton>

                      <Collapse in={!isCollapsed} timeout="auto" unmountOnExit>
                        <List disablePadding>
                          {group.items.map((conv) => {
                            const isSelected = selectedView === conv.id;
                            const title = getConversationTitle(conv);

                            return (
                              <ListItemButton
                                key={conv.id}
                                selected={isSelected}
                                onClick={() => {
                                  setSelectedView(conv.id);
                                  setMobileShowChat(true);
                                }}
                                sx={{
                                  py: 1,
                                  px: 1.75,
                                  borderLeft: 3,
                                  borderLeftColor: isSelected ? 'primary.main' : 'transparent',
                                  display: 'block',
                                }}
                              >
                                <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                                  <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', minWidth: 0 }}>
                                    {conv.type === 'super_admin_group' ? (
                                      <WorkspacePremiumOutlinedIcon sx={{ fontSize: 15, color: 'warning.main', flexShrink: 0 }} />
                                    ) : conv.type === 'team_group' ? (
                                      <GroupOutlinedIcon sx={{ fontSize: 15, color: 'primary.main', flexShrink: 0 }} />
                                    ) : conv.is_archived ? (
                                      <ArchiveOutlinedIcon sx={{ fontSize: 15, color: 'text.disabled', flexShrink: 0 }} />
                                    ) : (
                                      <PersonOutlineIcon sx={{ fontSize: 15, color: 'text.secondary', flexShrink: 0 }} />
                                    )}
                                    <Typography variant="caption" noWrap sx={{ fontWeight: 600 }}>
                                      {title}
                                    </Typography>
                                  </Stack>
                                  <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexShrink: 0 }}>
                                    <Typography variant="caption" color="text.disabled" sx={{ fontSize: '0.68rem', fontVariantNumeric: 'tabular-nums' }}>
                                      {formatShortTime(conv.last_message_at)}
                                    </Typography>
                                    {conv.unread_count > 0 && (
                                      <Chip
                                        label={conv.unread_count}
                                        color="error"
                                        size="small"
                                        sx={{ height: 18, minWidth: 18, fontSize: '0.65rem' }}
                                      />
                                    )}
                                  </Stack>
                                </Stack>
                                <Typography
                                  variant="caption"
                                  color="text.secondary"
                                  noWrap
                                  sx={{ display: 'block', mt: 0.25, fontSize: '0.72rem' }}
                                >
                                  {conv.last_message_preview ||
                                    (conv.is_archived ? conv.archived_reason || 'Arşivlendi' : 'Henüz mesaj yok')}
                                </Typography>
                              </ListItemButton>
                            );
                          })}
                        </List>
                      </Collapse>
                    </Box>
                  );
                })}
              </List>
            )}
          </Box>
        </Paper>

        {/* Sağ: Sohbet Penceresi veya Kurucu Hata/Geri Bildirim Kutusu */}
        <Paper
          sx={{
            display: { xs: mobileShowChat ? 'flex' : 'none', lg: 'flex' },
            flexDirection: 'column',
            overflow: 'hidden',
            maxHeight: '72vh',
          }}
        >
          {selectedView === 'reports' && isEffectiveFounder ? (
            <>
              <Stack
                direction="row"
                sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1, px: 2.5, py: 1.5, borderBottom: 1, borderColor: 'divider' }}
              >
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <IconButton
                    size="small"
                    onClick={() => setMobileShowChat(false)}
                    sx={{ display: { lg: 'none' } }}
                    aria-label="Listeye dön"
                  >
                    <ArrowBackIcon fontSize="small" />
                  </IconButton>
                  <InboxOutlinedIcon color="warning" fontSize="small" />
                  <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                    Hata &amp; Geri Bildirimler ({reports.length})
                  </Typography>
                </Stack>
                <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: 'wrap' }}>
                  {(
                    [
                      { id: 'all', label: 'Tümü' },
                      { id: 'unresolved', label: `Açık (${unreadReportsCount})` },
                      { id: 'system_error', label: 'Sistem Hatası' },
                      { id: 'user_feedback', label: 'Geri Bildirim' },
                    ] as const
                  ).map((f) => (
                    <Chip
                      key={f.id}
                      label={f.label}
                      clickable
                      size="small"
                      color={reportFilter === f.id ? 'primary' : 'default'}
                      variant={reportFilter === f.id ? 'filled' : 'outlined'}
                      onClick={() => setReportFilter(f.id)}
                    />
                  ))}
                </Stack>
              </Stack>

              <Box sx={{ flex: 1, overflowY: 'auto', p: 2 }}>
                {loadingReports ? (
                  <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center', display: 'block', py: 5 }}>
                    Bildirimler yükleniyor...
                  </Typography>
                ) : filteredReports.length === 0 ? (
                  <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center', display: 'block', py: 6 }}>
                    Bu filtrede hata veya geri bildirim kaydı bulunmuyor.
                  </Typography>
                ) : (
                  <Stack spacing={1.5}>
                    {filteredReports.map((rep) => (
                      <Paper
                        key={rep.id}
                        sx={{
                          p: 2,
                          opacity: rep.is_resolved ? 0.78 : 1,
                          bgcolor: rep.is_resolved ? 'background.default' : 'background.paper',
                        }}
                      >
                        <Stack spacing={1.25}>
                          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 1 }}>
                            <Stack direction="row" spacing={0.75} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                              {rep.report_type === 'system_error' ? (
                                <Chip
                                  icon={<WarningAmberOutlinedIcon sx={{ fontSize: 13 }} />}
                                  label="Sistem Hatası"
                                  color="error"
                                  variant="outlined"
                                  size="small"
                                />
                              ) : (
                                <Chip
                                  icon={<ForumOutlinedIcon sx={{ fontSize: 13 }} />}
                                  label="Geri Bildirim"
                                  color="primary"
                                  variant="outlined"
                                  size="small"
                                />
                              )}
                              <Chip label={rep.context_page} variant="outlined" size="small" />
                              {rep.is_resolved && (
                                <Chip
                                  icon={<DoneAllIcon sx={{ fontSize: 13 }} />}
                                  label="Çözüldü"
                                  color="success"
                                  variant="outlined"
                                  size="small"
                                />
                              )}
                            </Stack>
                            <Typography variant="caption" color="text.disabled" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                              {new Date(rep.created_at).toLocaleString('tr-TR')}
                            </Typography>
                          </Stack>

                          <Stack direction="row" spacing={0.75} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                            <Typography variant="caption" sx={{ fontWeight: 700 }}>
                              {rep.reporter_name || rep.reporter_email}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              ({rep.reporter_email})
                            </Typography>
                            {rep.reporter_role && (
                              <Chip label={rep.reporter_role} size="small" variant="outlined" sx={{ height: 18, fontSize: '0.66rem' }} />
                            )}
                          </Stack>

                          {rep.error_details && (
                            <Box
                              component="pre"
                              sx={{
                                m: 0,
                                p: 1.25,
                                maxHeight: 140,
                                overflowY: 'auto',
                                whiteSpace: 'pre-wrap',
                                fontFamily: 'monospace',
                                fontSize: '0.72rem',
                                borderRadius: 1,
                                border: 1,
                                borderColor: 'error.main',
                                bgcolor: 'background.default',
                              }}
                            >
                              {rep.error_details}
                            </Box>
                          )}

                          {rep.user_note && (
                            <Typography
                              variant="caption"
                              sx={{
                                p: 1.25,
                                borderRadius: 1,
                                bgcolor: 'background.default',
                                whiteSpace: 'pre-wrap',
                                display: 'block',
                              }}
                            >
                              {rep.user_note}
                            </Typography>
                          )}

                          <Divider />
                          <Stack direction="row" spacing={1} useFlexGap sx={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                            <Button
                              size="small"
                              variant="outlined"
                              color="success"
                              startIcon={<DoneAllIcon fontSize="small" />}
                              onClick={() => void handleToggleReportResolved(rep)}
                            >
                              {rep.is_resolved ? 'Yeniden Aç' : 'Çözüldü / Okundu İşaretle'}
                            </Button>
                            <Button
                              size="small"
                              variant="outlined"
                              color="primary"
                              disabled={startingChatEmail === rep.reporter_email}
                              startIcon={<ForumOutlinedIcon fontSize="small" />}
                              onClick={() => void handleStartDirectChat(rep.reporter_email)}
                            >
                              Kişiye Mesaj At
                            </Button>
                            <Button
                              size="small"
                              variant="outlined"
                              color="error"
                              startIcon={<DeleteOutlineIcon fontSize="small" />}
                              onClick={() => setConfirmDeleteReport(rep)}
                            >
                              Kalıcı Sil
                            </Button>
                          </Stack>
                        </Stack>
                      </Paper>
                    ))}
                  </Stack>
                )}
              </Box>
            </>
          ) : selectedConversation ? (
            <>
              <Stack
                direction="row"
                sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1, px: 2.5, py: 1.5, borderBottom: 1, borderColor: 'divider' }}
              >
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                  <IconButton
                    size="small"
                    onClick={() => setMobileShowChat(false)}
                    sx={{ display: { lg: 'none' } }}
                    aria-label="Listeye dön"
                  >
                    <ArrowBackIcon fontSize="small" />
                  </IconButton>
                  <Box sx={{ minWidth: 0 }}>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                      <Typography variant="subtitle2" noWrap sx={{ fontWeight: 700 }}>
                        {getConversationTitle(selectedConversation)}
                      </Typography>
                      {selectedConversation.is_archived && (
                        <Chip label="Arşiv" size="small" variant="outlined" sx={{ height: 20 }} />
                      )}
                    </Stack>
                    <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                      {getConversationSubtitle(selectedConversation)}
                    </Typography>
                  </Box>
                </Stack>

                {!isReadOnlyPreview && (
                  <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
                    <Tooltip title="Sohbet geçmişini yalnızca kendi ekranınızdan temizle">
                      <Button
                        size="small"
                        variant="outlined"
                        color="inherit"
                        startIcon={<CleaningServicesOutlinedIcon fontSize="small" />}
                        onClick={() => setConfirmClearConv(selectedConversation)}
                        sx={{ borderColor: 'divider' }}
                      >
                        Benden Temizle
                      </Button>
                    </Tooltip>
                    {isEffectiveFounder && (
                      <Tooltip title="Kurucu: Sohbeti veritabanından kalıcı olarak sil">
                        <Button
                          size="small"
                          variant="outlined"
                          color="error"
                          startIcon={<DeleteOutlineIcon fontSize="small" />}
                          onClick={() => setConfirmPermanentDeleteConv(selectedConversation)}
                        >
                          Kalıcı Sil
                        </Button>
                      </Tooltip>
                    )}
                  </Stack>
                )}
              </Stack>

              <Box sx={{ flex: 1, overflowY: 'auto', p: 2, bgcolor: 'background.default' }}>
                <Stack spacing={1.5}>
                  {hasMore && (
                    <Box sx={{ textAlign: 'center' }}>
                      <Button
                        size="small"
                        variant="outlined"
                        color="inherit"
                        disabled={loadingOlder}
                        onClick={() => void handleLoadOlder()}
                        sx={{ borderColor: 'divider', bgcolor: 'background.paper' }}
                      >
                        {loadingOlder ? 'Yükleniyor...' : 'Daha eski mesajları yükle'}
                      </Button>
                    </Box>
                  )}

                  {loadingMsgs ? (
                    <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center', py: 5 }}>
                      Mesajlar yükleniyor...
                    </Typography>
                  ) : messages.length === 0 ? (
                    <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center', py: 6 }}>
                      Bu sohbette henüz mesaj yok. İlk mesajı aşağıdan gönderebilirsiniz.
                    </Typography>
                  ) : (
                    messages.map((msg) => {
                      const isMine = msg.sender_email.toLowerCase() === myEmailLower;
                      return (
                        <Box
                          key={msg.id}
                          sx={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: isMine ? 'flex-end' : 'flex-start',
                          }}
                        >
                          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', mb: 0.25, px: 0.5 }}>
                            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, fontSize: '0.7rem' }}>
                              {isMine ? 'Siz' : msg.sender_name}
                            </Typography>
                            <Typography
                              variant="caption"
                              color="text.disabled"
                              sx={{ fontSize: '0.66rem', fontVariantNumeric: 'tabular-nums' }}
                            >
                              {new Date(msg.created_at).toLocaleString('tr-TR', {
                                day: '2-digit',
                                month: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </Typography>
                            {isMine && !msg.is_deleted && !isReadOnlyPreview && (
                              <Tooltip title="Bu mesajı sil">
                                <IconButton
                                  size="small"
                                  onClick={() => void handleDeleteOwnMessage(msg.id)}
                                  aria-label="Mesajı sil"
                                  sx={{ p: 0.25 }}
                                >
                                  <DeleteOutlineIcon sx={{ fontSize: 13 }} />
                                </IconButton>
                              </Tooltip>
                            )}
                          </Stack>
                          <Paper
                            sx={{
                              maxWidth: '82%',
                              px: 1.75,
                              py: 1,
                              borderRadius: 1.5,
                              ...(msg.is_deleted
                                ? {
                                    borderStyle: 'dashed',
                                    bgcolor: 'background.paper',
                                    fontStyle: 'italic',
                                    color: 'text.secondary',
                                  }
                                : isMine
                                  ? {
                                      bgcolor: 'primary.main',
                                      color: 'primary.contrastText',
                                      borderColor: 'primary.main',
                                    }
                                  : {
                                      bgcolor: 'background.paper',
                                      color: 'text.primary',
                                    }),
                            }}
                          >
                            <Typography
                              variant="body2"
                              sx={{
                                fontSize: '0.82rem',
                                lineHeight: 1.5,
                                whiteSpace: 'pre-wrap',
                                wordBreak: 'break-word',
                              }}
                            >
                              {msg.is_deleted ? 'Bu mesaj silindi' : msg.content}
                            </Typography>
                          </Paper>
                        </Box>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </Stack>
              </Box>

              {selectedConversation.is_archived ? (
                <Box sx={{ p: 1.5, borderTop: 1, borderColor: 'divider' }}>
                  <Alert severity="info" variant="outlined" icon={<ArchiveOutlinedIcon fontSize="small" />}>
                    <Typography variant="caption">
                      Bu sohbet arşivlenmiştir (salt okunur)
                      {selectedConversation.archived_reason ? ` — ${selectedConversation.archived_reason}` : ''}
                    </Typography>
                  </Alert>
                </Box>
              ) : isReadOnlyPreview ? (
                <Box sx={{ p: 1.5, borderTop: 1, borderColor: 'divider' }}>
                  <Alert severity="info" variant="outlined" icon={<LockOutlinedIcon fontSize="small" />}>
                    <Typography variant="caption">Önizleme modunda mesaj gönderilemez.</Typography>
                  </Alert>
                </Box>
              ) : (
                <Box
                  component="form"
                  onSubmit={handleSendMessage}
                  sx={{ p: 1.5, borderTop: 1, borderColor: 'divider', bgcolor: 'background.paper' }}
                >
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-end' }}>
                    <TextField
                      fullWidth
                      multiline
                      maxRows={4}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSendMessage(e);
                        }
                      }}
                      placeholder="Düz metin mesajınızı yazın (Enter: Gönder, Shift+Enter: Yeni satır)..."
                      slotProps={{
                        htmlInput: { maxLength: 1000 },
                      }}
                    />
                    <Tooltip title="Gönder">
                      <span>
                        <IconButton
                          type="submit"
                          color="primary"
                          disabled={sending || !draftText.trim()}
                          aria-label="Gönder"
                          sx={{
                            border: 1,
                            borderColor: 'primary.main',
                            borderRadius: 1,
                            height: 40,
                            width: 40,
                          }}
                        >
                          <SendIcon fontSize="small" />
                        </IconButton>
                      </span>
                    </Tooltip>
                  </Stack>
                  <Stack direction="row" sx={{ justifyContent: 'space-between', mt: 0.5, px: 0.25 }}>
                    <Typography variant="caption" color="text.disabled" sx={{ fontSize: '0.68rem' }}>
                      Enter: Gönder • Shift+Enter: Yeni satır
                    </Typography>
                    <Typography variant="caption" color="text.disabled" sx={{ fontSize: '0.68rem', fontVariantNumeric: 'tabular-nums' }}>
                      {draftText.length}/1000
                    </Typography>
                  </Stack>
                </Box>
              )}
            </>
          ) : (
            <Stack
              spacing={1}
              sx={{ alignItems: 'center', justifyContent: 'center', flex: 1, p: 5, textAlign: 'center' }}
            >
              <ForumOutlinedIcon sx={{ fontSize: 36, color: 'text.disabled' }} />
              <Typography variant="caption" color="text.secondary">
                Görüntülemek için soldan bir sohbet seçin veya yeni mesaj başlatın.
              </Typography>
            </Stack>
          )}
        </Paper>
      </Box>

      {/* "+ Yeni Mesaj" Yetkili Alıcı Seçici Modalı */}
      <Dialog open={newChatOpen} onClose={() => setNewChatOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <MapsUgcOutlinedIcon color="primary" fontSize="small" />
            <span>Yeni Birebir Mesaj</span>
          </Stack>
          <IconButton size="small" onClick={() => setNewChatOpen(false)} aria-label="Kapat">
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>

        <DialogContent sx={{ p: 0 }}>
          <Box sx={{ p: 2, borderBottom: 1, borderColor: 'divider' }}>
            <TextField
              autoFocus
              fullWidth
              value={contactSearch}
              onChange={(e) => setContactSearch(e.target.value)}
              placeholder="Ad-soyad, e-posta, rol veya takım ara..."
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
          </Box>

          <Box sx={{ maxHeight: 380, overflowY: 'auto', p: 1.5 }}>
            {loadingContacts ? (
              <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center', display: 'block', py: 4 }}>
                Yetkili alıcılar yükleniyor...
              </Typography>
            ) : groupedContacts.admins.length === 0 &&
              groupedContacts.captains.length === 0 &&
              groupedContacts.members.length === 0 ? (
              <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center', display: 'block', py: 4 }}>
                Mesajlaşabileceğiniz uygun kişi bulunamadı.
              </Typography>
            ) : (
              <Stack spacing={2}>
                {groupedContacts.admins.length > 0 && (
                  <Box>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ fontWeight: 700, px: 1, textTransform: 'uppercase' }}
                    >
                      Yönetim
                    </Typography>
                    <List dense disablePadding>
                      {groupedContacts.admins.map((c) => (
                        <ListItemButton
                          key={`admin-${c.email}`}
                          disabled={startingChatEmail === c.email}
                          onClick={() => void handleStartDirectChat(c.email, null)}
                          sx={{ borderRadius: 1 }}
                        >
                          <ListItemIcon sx={{ minWidth: 32 }}>
                            <ShieldOutlinedIcon fontSize="small" color="primary" />
                          </ListItemIcon>
                          <ListItemText
                            primary={<Typography variant="body2" sx={{ fontWeight: 600 }}>{c.full_name}</Typography>}
                            secondary={`${c.role_label} • ${c.email}`}
                          />
                          <Chip label="Mesaj At" size="small" color="primary" variant="outlined" />
                        </ListItemButton>
                      ))}
                    </List>
                  </Box>
                )}

                {groupedContacts.captains.length > 0 && (
                  <Box>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ fontWeight: 700, px: 1, textTransform: 'uppercase' }}
                    >
                      Takım Kaptanları
                    </Typography>
                    <List dense disablePadding>
                      {groupedContacts.captains.map((c) => (
                        <ListItemButton
                          key={`cap-${c.email}-${c.team_id ?? ''}`}
                          disabled={startingChatEmail === c.email}
                          onClick={() => void handleStartDirectChat(c.email, c.team_id)}
                          sx={{ borderRadius: 1 }}
                        >
                          <ListItemText
                            primary={<Typography variant="body2" sx={{ fontWeight: 600 }}>{c.full_name}</Typography>}
                            secondary={`${c.team_name ? `${c.team_name} • ` : ''}${c.email}`}
                          />
                          <Chip label="Mesaj At" size="small" color="primary" variant="outlined" />
                        </ListItemButton>
                      ))}
                    </List>
                  </Box>
                )}

                {groupedContacts.members.length > 0 && (
                  <Box>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ fontWeight: 700, px: 1, textTransform: 'uppercase' }}
                    >
                      Takım Üyeleri
                    </Typography>
                    <List dense disablePadding>
                      {groupedContacts.members.map((c) => (
                        <ListItemButton
                          key={`mem-${c.email}-${c.team_id ?? ''}`}
                          disabled={startingChatEmail === c.email}
                          onClick={() => void handleStartDirectChat(c.email, c.team_id)}
                          sx={{ borderRadius: 1 }}
                        >
                          <ListItemText
                            primary={<Typography variant="body2" sx={{ fontWeight: 600 }}>{c.full_name}</Typography>}
                            secondary={`${c.team_name ? `${c.team_name} • ` : ''}${c.role_label} • ${c.email}`}
                          />
                          <Chip label="Mesaj At" size="small" color="primary" variant="outlined" />
                        </ListItemButton>
                      ))}
                    </List>
                  </Box>
                )}
              </Stack>
            )}
          </Box>
        </DialogContent>
      </Dialog>

      {confirmClearConv && (
        <ConfirmDeleteModal
          title="Sohbeti Benden Temizle"
          description={`"${getConversationTitle(confirmClearConv)}" sohbetindeki mevcut mesaj geçmişi yalnızca sizin ekranınızdan temizlenecektir. Karşı taraftaki mesajlar silinmez.`}
          confirmLabel="Evet, Benden Temizle"
          onClose={() => setConfirmClearConv(null)}
          onConfirm={() => handleConfirmClearForMe(confirmClearConv)}
        />
      )}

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
    </Stack>
  );
}
