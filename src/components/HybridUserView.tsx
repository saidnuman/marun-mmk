import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Box, CircularProgress, Stack, Typography } from '@mui/material';
import { fetchMyConversations, fetchTeams } from '../lib/api';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import type { Team } from '../types/database';
import { CaptainView } from './CaptainView';
import { MemberView } from './MemberView';

/**
 * Birleşik Yetki (Union) Takım Kabuğu (v8):
 * Giriş yapan (veya önizlenen) kullanıcı üye/kaptan olduğu TÜM takımları üstteki seçicide
 * takım bazlı rol rozetiyle ("Atabey • Takım Kaptanı", "Decaocto • Üye") görür.
 * Oturum başına TEK hafif Supabase Realtime kanalını burada yönetir; takım değiştirirken
 * kanal çoğalmaz veya düşmez.
 */
export function HybridUserView() {
  const { capabilities, realCapabilities, isPreviewMode, previewTarget, previewData } = useAuth();
  const [teams, setTeams] = useState<Team[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [totalUnreadMessages, setTotalUnreadMessages] = useState(0);
  const [realtimeSignal, setRealtimeSignal] = useState(0);
  const [changeRequestSignal, setChangeRequestSignal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const captainTeamIds = useMemo(
    () => new Set(capabilities?.captain_team_ids ?? []),
    [capabilities],
  );
  const allMyTeamIds = useMemo(() => {
    const s = new Set<string>(capabilities?.all_affiliated_team_ids ?? []);
    for (const id of capabilities?.captain_team_ids ?? []) s.add(id);
    for (const id of capabilities?.member_team_ids ?? []) s.add(id);
    return s;
  }, [capabilities]);

  const refreshUnreadCount = useCallback(async () => {
    if (isPreviewMode && !realCapabilities?.is_founder) {
      setTotalUnreadMessages(0);
      return;
    }
    const previewEmail = isPreviewMode && realCapabilities?.is_founder ? previewTarget?.email : null;
    if (isPreviewMode && !previewEmail) {
      setTotalUnreadMessages(0);
      return;
    }
    try {
      const convs = await fetchMyConversations(previewEmail);
      setTotalUnreadMessages(convs.reduce((sum, c) => sum + (c.unread_count || 0), 0));
    } catch {
      // silent
    }
  }, [isPreviewMode, realCapabilities?.is_founder, previewTarget?.email]);

  const loadTeams = useCallback(async () => {
    try {
      const list =
        isPreviewMode && previewData
          ? previewData.teams.filter((t) => allMyTeamIds.has(t.id))
          : await fetchTeams();

      const sorted = [...list].sort((a, b) => {
        const aCap = captainTeamIds.has(a.id) ? 0 : 1;
        const bCap = captainTeamIds.has(b.id) ? 0 : 1;
        if (aCap !== bCap) return aCap - bCap;
        return a.name.localeCompare(b.name, 'tr');
      });

      setTeams(sorted);
      setSelectedTeamId((prev) => {
        if (prev && sorted.some((t) => t.id === prev)) return prev;
        return sorted[0]?.id ?? '';
      });
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Takım listesi alınamadı.');
    } finally {
      setLoading(false);
    }
  }, [isPreviewMode, previewData, allMyTeamIds, captainTeamIds]);

  useEffect(() => {
    void loadTeams();
    void refreshUnreadCount();
  }, [loadTeams, refreshUnreadCount]);

  useEffect(() => {
    if (isPreviewMode) return;
    const channel = supabase
      .channel('hybrid-user-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => {
        setRealtimeSignal((n) => n + 1);
        void refreshUnreadCount();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, () => {
        setRealtimeSignal((n) => n + 1);
        void refreshUnreadCount();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'change_requests' }, () => {
        setChangeRequestSignal((n) => n + 1);
        void loadTeams();
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [isPreviewMode, refreshUnreadCount, loadTeams]);

  const teamRoleBadges = useMemo(() => {
    const map: Record<string, string> = {};
    for (const t of teams) {
      map[t.id] = captainTeamIds.has(t.id) ? 'Takım Kaptanı' : 'Üye';
    }
    return map;
  }, [teams, captainTeamIds]);

  if (loading && teams.length === 0) {
    return (
      <Box
        sx={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: 'background.default',
        }}
      >
        <Stack spacing={1.5} sx={{ alignItems: 'center' }}>
          <CircularProgress size={32} />
          <Typography variant="caption" color="text.secondary">
            Takımlar yükleniyor...
          </Typography>
        </Stack>
      </Box>
    );
  }

  if (error && teams.length === 0) {
    return (
      <Box
        sx={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: 'background.default',
          p: 3,
        }}
      >
        <Alert severity="error" variant="outlined" sx={{ maxWidth: 440 }}>
          {error}
        </Alert>
      </Box>
    );
  }

  const isCaptainForSelected = selectedTeamId
    ? captainTeamIds.has(selectedTeamId)
    : (capabilities?.captain_team_ids.length ?? 0) > 0;

  if (isCaptainForSelected) {
    return (
      <CaptainView
        allUserTeams={teams}
        selectedTeamIdOverride={selectedTeamId}
        onSelectTeamOverride={setSelectedTeamId}
        teamRoleBadges={teamRoleBadges}
        onRefreshTeams={loadTeams}
        totalUnreadOverride={totalUnreadMessages}
        realtimeSignalOverride={realtimeSignal}
        changeRequestSignalOverride={changeRequestSignal}
        onUnreadChangeOverride={refreshUnreadCount}
      />
    );
  }

  return (
    <MemberView
      teamsOverride={teams}
      selectedTeamIdOverride={selectedTeamId}
      onSelectTeamOverride={setSelectedTeamId}
      teamRoleBadges={teamRoleBadges}
      totalUnreadOverride={totalUnreadMessages}
      realtimeSignalOverride={realtimeSignal}
      onUnreadChangeOverride={refreshUnreadCount}
    />
  );
}
