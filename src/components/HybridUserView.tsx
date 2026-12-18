import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchTeams } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import type { Team } from '../types/database';
import { CaptainView } from './CaptainView';
import { MemberView } from './MemberView';

/**
 * Hibrit yetki kabuğu:
 * Giriş yapan (veya önizlenen) kullanıcı üye/kaptan olduğu TÜM takımları üstteki seçicide görür.
 * Kaptan olduğu takımı seçtiğinde Kaptan arayüzü (taslak düzenleme, onay talebi, sohbet),
 * Üye/Birim Başkanı olduğu takımı seçtiğinde ise Salt Okunur Üye ekranı açılır.
 */
export function HybridUserView() {
  const { profile, isPreviewMode, previewData } = useAuth();
  const [teams, setTeams] = useState<Team[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const captainTeamIds = useMemo(() => new Set(profile?.captain_team_ids ?? []), [profile]);
  const allMyTeamIds = useMemo(() => {
    const s = new Set<string>(profile?.member_team_ids ?? []);
    for (const id of profile?.captain_team_ids ?? []) s.add(id);
    return s;
  }, [profile]);

  const loadTeams = useCallback(async () => {
    try {
      const list =
        isPreviewMode && previewData
          ? previewData.teams.filter((t) => allMyTeamIds.has(t.id))
          : await fetchTeams();

      // Kaptan olunan takımlar üstte, ardından alfabetik sıralı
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
  }, [loadTeams]);

  const teamRoleBadges = useMemo(() => {
    const map: Record<string, string> = {};
    for (const t of teams) {
      map[t.id] = captainTeamIds.has(t.id) ? 'Kaptan' : 'Üye';
    }
    return map;
  }, [teams, captainTeamIds]);

  if (loading && teams.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="text-center space-y-2">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-sky-600 dark:border-slate-700 dark:border-t-sky-400" />
          <p className="text-xs text-slate-500 dark:text-slate-400">Takımlar yükleniyor...</p>
        </div>
      </div>
    );
  }

  if (error && teams.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="max-w-md rounded-xl border border-rose-200 bg-white p-6 text-sm text-rose-700 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300">
          {error}
        </div>
      </div>
    );
  }

  const isCaptainForSelected = selectedTeamId ? captainTeamIds.has(selectedTeamId) : profile?.role === 'captain';

  if (isCaptainForSelected) {
    return (
      <CaptainView
        allUserTeams={teams}
        selectedTeamIdOverride={selectedTeamId}
        onSelectTeamOverride={setSelectedTeamId}
        teamRoleBadges={teamRoleBadges}
        onRefreshTeams={loadTeams}
      />
    );
  }

  return (
    <MemberView
      teamsOverride={teams}
      selectedTeamIdOverride={selectedTeamId}
      onSelectTeamOverride={setSelectedTeamId}
      teamRoleBadges={teamRoleBadges}
    />
  );
}
