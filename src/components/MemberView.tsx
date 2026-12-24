import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Box,
  Chip,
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
  Typography,
} from '@mui/material';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import GroupOutlinedIcon from '@mui/icons-material/GroupOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { fetchMyConversations, fetchTeamMembersSafe, fetchTeams } from '../lib/api';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import type { Member, Team } from '../types/database';
import { Navbar } from './Navbar';
import { IsgBadge, MemberEmailCell, RoleBadge, TeamStatusBadge } from './StatusBadge';
import { getMemberEmailList } from '../lib/emailUtils';
import { AdminContactFooter } from './AdminContactFooter';
import { MessagesTab } from './MessagesTab';

type MemberTab = 'team' | 'messages';

interface MemberViewProps {
  teamsOverride?: Team[];
  selectedTeamIdOverride?: string;
  onSelectTeamOverride?: (teamId: string) => void;
  teamRoleBadges?: Record<string, string>;
  totalUnreadOverride?: number;
  realtimeSignalOverride?: number;
  onUnreadChangeOverride?: () => void;
}

export function MemberView({
  teamsOverride,
  selectedTeamIdOverride,
  onSelectTeamOverride,
  teamRoleBadges,
  totalUnreadOverride,
  realtimeSignalOverride,
  onUnreadChangeOverride,
}: MemberViewProps = {}) {
  const { profile, realProfile, isPreviewMode, previewTarget, previewData } = useAuth();
  const [activeTab, setActiveTab] = useState<MemberTab>('team');
  const [internalTeams, setInternalTeams] = useState<Team[]>([]);
  const [internalSelectedTeamId, setInternalSelectedTeamId] = useState<string>('');
  const [members, setMembers] = useState<Member[]>([]);
  const [totalUnreadMessages, setTotalUnreadMessages] = useState(0);
  const [realtimeSignal, setRealtimeSignal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshUnreadCount = useCallback(async () => {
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
      setTotalUnreadMessages(convs.reduce((s, c) => s + (c.unread_count || 0), 0));
    } catch {
      // silent
    }
  }, [isPreviewMode, realProfile?.is_founder, previewTarget?.email]);

  const hasParentRealtime = onUnreadChangeOverride !== undefined;
  const effectiveUnreadMessages = hasParentRealtime ? (totalUnreadOverride ?? 0) : totalUnreadMessages;
  const effectiveRealtimeSignal = hasParentRealtime ? (realtimeSignalOverride ?? 0) : realtimeSignal;
  const effectiveOnUnreadChange = hasParentRealtime ? onUnreadChangeOverride! : refreshUnreadCount;

  useEffect(() => {
    if (!hasParentRealtime) {
      void refreshUnreadCount();
    }
  }, [hasParentRealtime, refreshUnreadCount]);

  useEffect(() => {
    if (hasParentRealtime || isPreviewMode) return;
    const channel = supabase
      .channel('member-realtime-messages')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => {
        setRealtimeSignal((n) => n + 1);
        void refreshUnreadCount();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, () => {
        setRealtimeSignal((n) => n + 1);
        void refreshUnreadCount();
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [hasParentRealtime, isPreviewMode, refreshUnreadCount]);

  const isControlled = Boolean(teamsOverride && onSelectTeamOverride);
  const teams = isControlled ? teamsOverride! : internalTeams;
  const selectedTeamId = isControlled ? (selectedTeamIdOverride ?? '') : internalSelectedTeamId;
  const setSelectedTeamId = isControlled ? onSelectTeamOverride! : setInternalSelectedTeamId;

  const memberTeamIds = useMemo(() => new Set(profile?.member_team_ids ?? []), [profile]);

  useEffect(() => {
    if (isControlled) {
      if (!selectedTeamId) setLoading(false);
      return;
    }

    if (isPreviewMode && previewData) {
      const myTeams = previewData.teams.filter((t) => memberTeamIds.has(t.id));
      setInternalTeams(myTeams);
      if (myTeams.length > 0) {
        setInternalSelectedTeamId((prev) => (prev && myTeams.some((t) => t.id === prev) ? prev : myTeams[0].id));
      } else {
        setInternalSelectedTeamId('');
        setLoading(false);
      }
      return;
    }

    let active = true;
    fetchTeams()
      .then((list) => {
        if (!active) return;
        setInternalTeams(list);
        if (list.length > 0) {
          setInternalSelectedTeamId(list[0].id);
        } else {
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Takım bilgisi alınamadı.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isControlled, selectedTeamId, isPreviewMode, previewData, memberTeamIds]);

  useEffect(() => {
    if (!selectedTeamId) return;

    if (isPreviewMode && previewTarget && previewData) {
      const targetEmailSet = new Set(
        (previewTarget.allEmails && previewTarget.allEmails.length > 0
          ? previewTarget.allEmails
          : getMemberEmailList(previewTarget.email, previewTarget.secondaryEmail)
        ).map((e) => e.trim().toLowerCase()),
      );
      const targetIds = new Set(previewTarget.memberIds);

      const simulatedMembers = previewData.members
        .filter((m) => m.team_id === selectedTeamId)
        .sort((a, b) => {
          if (a.role === 'Takım Kaptanı' && b.role !== 'Takım Kaptanı') return -1;
          if (a.role !== 'Takım Kaptanı' && b.role === 'Takım Kaptanı') return 1;
          return a.full_name.localeCompare(b.full_name, 'tr');
        })
        .map<Member>((m) => {
          const memberEmails = getMemberEmailList(m.email, m.secondary_email);
          const isSelf =
            targetIds.has(m.id) ||
            memberEmails.some((em) => targetEmailSet.has(em));
          return {
            id: m.id,
            team_id: m.team_id,
            full_name: m.full_name,
            role: m.role,
            email: isSelf ? m.email : null,
            secondary_email: isSelf ? (m.secondary_email ?? null) : null,
            phone: isSelf ? m.phone : null,
            student_no: isSelf ? m.student_no : null,
            department: isSelf ? m.department : null,
            isg_status: isSelf ? m.isg_status : null,
            isg_form_link: isSelf ? m.isg_form_link : null,
            is_self: isSelf,
            created_at: m.created_at,
            updated_at: m.updated_at,
          };
        });

      setMembers(simulatedMembers);
      setError(null);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    fetchTeamMembersSafe(selectedTeamId)
      .then((list) => {
        if (!active) return;
        setMembers(list);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Üye listesi alınamadı.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedTeamId, isPreviewMode, previewTarget, previewData]);

  const currentTeam = teams.find((t) => t.id === selectedTeamId);

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', bgcolor: 'background.default' }}>
      <Navbar
        teamsForSwitcher={teams}
        selectedTeamId={selectedTeamId}
        onSelectTeam={setSelectedTeamId}
        teamRoleBadges={teamRoleBadges}
        activeRoleOverride="member"
      />

      <Box
        component="main"
        sx={{ flex: 1, width: '100%', maxWidth: 1280, mx: 'auto', px: { xs: 2, sm: 3 }, py: 3 }}
      >
        <Stack spacing={2.5}>
          <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
            <Tabs
              value={activeTab}
              onChange={(_, val: MemberTab) => setActiveTab(val)}
              variant="scrollable"
              scrollButtons="auto"
            >
              <Tab
                value="team"
                icon={<GroupOutlinedIcon fontSize="small" />}
                iconPosition="start"
                label="Takım Bilgileri"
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

              {currentTeam && (
                <Paper sx={{ p: 2.5 }}>
                  <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 2 }}>
                    <Box>
                      <Stack direction="row" spacing={1.25} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                        <Typography variant="h6">{currentTeam.name}</Typography>
                        <TeamStatusBadge status={currentTeam.status} />
                      </Stack>
                      {currentTeam.category && (
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                          {currentTeam.category}
                        </Typography>
                      )}
                    </Box>
                    <Chip
                      icon={<LockOutlinedIcon sx={{ fontSize: 14 }} />}
                      label="Salt Okunur Görünüm"
                      variant="outlined"
                    />
                  </Stack>

                  {currentTeam.contact_note && (
                    <Box sx={{ mt: 2, px: 1.75, py: 1, bgcolor: 'background.default', borderRadius: 1 }}>
                      <Typography variant="caption" color="text.secondary">
                        <strong>Takım Notu:</strong> {currentTeam.contact_note}
                      </Typography>
                    </Box>
                  )}
                </Paper>
              )}

              <TableContainer component={Paper}>
                <Stack
                  direction="row"
                  sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1, px: 2.5, py: 1.75, borderBottom: 1, borderColor: 'divider' }}
                >
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <GroupOutlinedIcon fontSize="small" color="action" />
                    <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                      Takım Üyeleri ({members.length})
                    </Typography>
                  </Stack>
                  <Typography variant="caption" color="text.secondary">
                    Kişisel gizlilik gereği yalnızca kendi detaylı bilgilerinizi görebilirsiniz.
                  </Typography>
                </Stack>

                {loading ? (
                  <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', py: 5 }}>
                    Yükleniyor...
                  </Typography>
                ) : members.length === 0 ? (
                  <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', py: 5 }}>
                    Üye kaydı bulunamadı.
                  </Typography>
                ) : (
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Ad-Soyad</TableCell>
                        <TableCell>Görev</TableCell>
                        <TableCell>E-posta</TableCell>
                        <TableCell>Telefon</TableCell>
                        <TableCell>Öğrenci No</TableCell>
                        <TableCell>Bölüm</TableCell>
                        <TableCell>İSG</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {members.map((m) => (
                        <TableRow
                          key={m.id}
                          hover
                          selected={Boolean(m.is_self)}
                        >
                          <TableCell sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                              <span>{m.full_name}</span>
                              {m.is_self && (
                                <Chip label="Siz" color="primary" size="small" variant="outlined" sx={{ height: 20 }} />
                              )}
                            </Stack>
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>
                            <RoleBadge role={m.role} />
                          </TableCell>
                          <TableCell>
                            {m.is_self ? (
                              <MemberEmailCell email={m.email} secondaryEmail={m.secondary_email} />
                            ) : (
                              <Typography variant="caption" color="text.disabled">
                                Gizli
                              </Typography>
                            )}
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                            {m.is_self ? (
                              <Typography variant="caption">{m.phone || '—'}</Typography>
                            ) : (
                              <Typography variant="caption" color="text.disabled">
                                Gizli
                              </Typography>
                            )}
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                            {m.is_self ? (
                              <Typography variant="caption">{m.student_no || '—'}</Typography>
                            ) : (
                              <Typography variant="caption" color="text.disabled">
                                Gizli
                              </Typography>
                            )}
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>
                            {m.is_self ? (
                              <Typography variant="caption">{m.department || '—'}</Typography>
                            ) : (
                              <Typography variant="caption" color="text.disabled">
                                Gizli
                              </Typography>
                            )}
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>
                            {m.is_self ? (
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
                            ) : (
                              <Typography variant="caption" color="text.disabled">
                                Gizli
                              </Typography>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </TableContainer>
            </Stack>
          )}
        </Stack>
      </Box>

      <AdminContactFooter />
    </Box>
  );
}
