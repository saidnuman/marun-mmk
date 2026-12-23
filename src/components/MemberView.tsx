import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, Lock, MessageSquare, Users } from 'lucide-react';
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

  // Tek hafif Realtime kanalı (yalnızca üst bileşenden sağlanmadıysa açılır)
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
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950">
      <Navbar
        teamsForSwitcher={teams}
        selectedTeamId={selectedTeamId}
        onSelectTeam={setSelectedTeamId}
        teamRoleBadges={teamRoleBadges}
        activeRoleOverride="member"
      />

      <main className="flex-1 w-full mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-5">
        {/* Üye Sekme Çubuğu */}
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
              Takım Bilgileri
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

        {currentTeam && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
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
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                <Lock className="h-3.5 w-3.5" />
                Salt Okunur Görünüm
              </div>
            </div>

            {currentTeam.contact_note && (
              <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                <span className="font-semibold">Takım Notu:</span> {currentTeam.contact_note}
              </p>
            )}
          </div>
        )}

        <div className="rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Takım Üyeleri ({members.length})
              </h2>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Kişisel gizlilik gereği yalnızca kendi detaylı bilgilerinizi görebilirsiniz.
            </span>
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Yükleniyor...</div>
          ) : members.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Üye kaydı bulunamadı.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Ad-Soyad</th>
                    <th className="px-4 py-3">Görev</th>
                    <th className="px-4 py-3">E-posta</th>
                    <th className="px-4 py-3">Telefon</th>
                    <th className="px-4 py-3">Öğrenci No</th>
                    <th className="px-4 py-3">Bölüm</th>
                    <th className="px-4 py-3">İSG</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {members.map((m) => (
                    <tr
                      key={m.id}
                      className={
                        m.is_self
                          ? 'bg-sky-50/50 dark:bg-sky-950/20'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                      }
                    >
                      <td className="px-4 py-3 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                        {m.full_name}
                        {m.is_self && (
                          <span className="ml-2 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-900/60 dark:text-sky-300">
                            Siz
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <RoleBadge role={m.role} />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                        {m.is_self ? (
                          <MemberEmailCell email={m.email} secondaryEmail={m.secondary_email} />
                        ) : (
                          <span className="text-xs text-slate-400">Gizli</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {m.is_self ? (m.phone || '—') : <span className="text-xs text-slate-400">Gizli</span>}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {m.is_self ? (m.student_no || '—') : <span className="text-xs text-slate-400">Gizli</span>}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {m.is_self ? (m.department || '—') : <span className="text-xs text-slate-400">Gizli</span>}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {m.is_self ? (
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
                        ) : (
                          <span className="text-xs text-slate-400">Gizli</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        </div>
        )}
      </main>

      <AdminContactFooter />
    </div>
  );
}
