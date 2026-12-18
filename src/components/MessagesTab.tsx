import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronUp, MessageSquare, Search, Send } from 'lucide-react';
import {
  PREVIEW_SIMULATED_TOAST,
  fetchTeamMessages,
  markTeamMessagesRead,
  sendTeamMessage,
} from '../lib/api';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import type { Team, TeamMessage } from '../types/database';

interface MessagesTabProps {
  teams: Team[];
  viewerRole: 'super_admin' | 'captain';
  unreadCounts: Record<string, number>;
  onUnreadChange: () => Promise<void> | void;
  initialTeamId?: string;
}

const PAGE_SIZE = 50;
const MAX_LENGTH = 1000;

export function MessagesTab({
  teams,
  viewerRole,
  unreadCounts,
  onUnreadChange,
  initialTeamId,
}: MessagesTabProps) {
  const { profile, isPreviewMode } = useAuth();
  const { showToast } = useToast();

  const [selectedTeamId, setSelectedTeamId] = useState<string>(initialTeamId || teams[0]?.id || '');
  const [teamSearch, setTeamSearch] = useState('');
  const [messages, setMessages] = useState<TeamMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selectedTeamId && teams.length > 0) {
      setSelectedTeamId(teams[0].id);
    } else if (selectedTeamId && teams.length > 0 && !teams.some((t) => t.id === selectedTeamId)) {
      setSelectedTeamId(teams[0].id);
    }
  }, [teams, selectedTeamId]);

  const filteredTeams = useMemo(() => {
    const q = teamSearch.trim().toLocaleLowerCase('tr');
    const list = q
      ? teams.filter(
          (t) =>
            t.name.toLocaleLowerCase('tr').includes(q) ||
            t.category.toLocaleLowerCase('tr').includes(q),
        )
      : [...teams];

    // Sort teams with unread messages first, then alphabetically
    return list.sort((a, b) => {
      const ua = unreadCounts[a.id] ?? 0;
      const ub = unreadCounts[b.id] ?? 0;
      if (ua !== ub) return ub - ua;
      return a.name.localeCompare(b.name, 'tr');
    });
  }, [teams, teamSearch, unreadCounts]);

  const selectedTeam = useMemo(
    () => teams.find((t) => t.id === selectedTeamId) ?? null,
    [teams, selectedTeamId],
  );

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    });
  }, []);

  const loadInitialMessages = useCallback(
    async (teamId: string) => {
      if (!teamId) {
        setMessages([]);
        setHasMore(false);
        return;
      }
      setLoading(true);
      try {
        const res = await fetchTeamMessages(teamId, PAGE_SIZE);
        setMessages(res.messages);
        setHasMore(res.hasMore);
        scrollToBottom();

        if (!isPreviewMode) {
          const marked = await markTeamMessagesRead(teamId);
          if (marked > 0) {
            await onUnreadChange();
          }
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Mesajlar yüklenemedi.', 'error');
      } finally {
        setLoading(false);
      }
    },
    [isPreviewMode, onUnreadChange, scrollToBottom, showToast],
  );

  useEffect(() => {
    if (selectedTeamId) {
      void loadInitialMessages(selectedTeamId);
    }
  }, [selectedTeamId, loadInitialMessages]);

  // Realtime subscription for incoming messages in the currently open team channel
  useEffect(() => {
    if (!selectedTeamId || isPreviewMode) return;

    const channel = supabase
      .channel(`team-chat-${selectedTeamId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'team_messages',
          filter: `team_id=eq.${selectedTeamId}`,
        },
        (payload) => {
          const incoming = payload.new as TeamMessage;
          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            return [...prev, incoming];
          });
          scrollToBottom();

          const needsRead =
            (viewerRole === 'super_admin' && !incoming.read_by_admin) ||
            (viewerRole === 'captain' && !incoming.read_by_captain);

          if (needsRead) {
            void markTeamMessagesRead(selectedTeamId).then(() => onUnreadChange());
          }
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [selectedTeamId, viewerRole, onUnreadChange, scrollToBottom]);

  const handleLoadOlder = async () => {
    if (!selectedTeamId || !hasMore || loadingOlder || messages.length === 0) return;
    const oldest = messages[0];
    const prevScrollHeight = scrollContainerRef.current?.scrollHeight ?? 0;

    setLoadingOlder(true);
    try {
      const res = await fetchTeamMessages(selectedTeamId, PAGE_SIZE, oldest.created_at);
      setMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        const uniqueOlder = res.messages.filter((m) => !existingIds.has(m.id));
        return [...uniqueOlder, ...prev];
      });
      setHasMore(res.hasMore);

      requestAnimationFrame(() => {
        if (scrollContainerRef.current) {
          const newScrollHeight = scrollContainerRef.current.scrollHeight;
          scrollContainerRef.current.scrollTop = newScrollHeight - prevScrollHeight;
        }
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Eski mesajlar yüklenemedi.', 'error');
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const content = draft.trim();
    if (!selectedTeamId || !content || sending) return;
    if (content.length > MAX_LENGTH) {
      showToast(`Mesaj en fazla ${MAX_LENGTH} karakter olabilir.`, 'error');
      return;
    }

    if (isPreviewMode) {
      setDraft('');
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      return;
    }

    try {
      setSending(true);
      const sent = await sendTeamMessage(selectedTeamId, content);
      setDraft('');
      setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      scrollToBottom();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Mesaj gönderilemedi.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
      {/* Sol: Takım Sohbet Kanalları */}
      <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 flex flex-col overflow-hidden h-[68vh]">
        <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
              {viewerRole === 'super_admin' ? `Takım Kanalları (${teams.length})` : 'Takım Sohbeti'}
            </span>
          </div>
          {viewerRole === 'super_admin' && (
            <div className="relative">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={teamSearch}
                onChange={(e) => setTeamSearch(e.target.value)}
                placeholder="Takım ara..."
                className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          )}
        </div>

        <ul className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
          {filteredTeams.map((team) => {
            const unread = unreadCounts[team.id] ?? 0;
            const isSelected = team.id === selectedTeamId;
            return (
              <li key={team.id}>
                <button
                  type="button"
                  onClick={() => setSelectedTeamId(team.id)}
                  className={`w-full text-left px-4 py-3 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-sky-50/80 border-l-4 border-sky-600 dark:bg-sky-950/40 dark:border-sky-400'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{team.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {team.category || 'Takım Kanalı'}
                    </p>
                  </div>
                  {unread > 0 && (
                    <span className="shrink-0 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-sky-600 px-1.5 text-[11px] font-bold text-white">
                      {unread}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
          {filteredTeams.length === 0 && (
            <li className="p-6 text-center text-xs text-slate-500">Takım bulunamadı.</li>
          )}
        </ul>
      </div>

      {/* Sağ: Aktif Sohbet Alanı */}
      <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 flex flex-col overflow-hidden h-[68vh]">
        {selectedTeam ? (
          <>
            <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">{selectedTeam.name}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {viewerRole === 'super_admin'
                    ? 'Süper Admin ↔ Takım Kaptan(lar)ı sohbet kanalı (Yalnızca düz metin)'
                    : 'Süper Admin ile doğrudan iletişim kanalı (Yalnızca düz metin)'}
                </p>
              </div>
            </div>

            <div
              ref={scrollContainerRef}
              className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/70 dark:bg-slate-950/40"
            >
              {hasMore && (
                <div className="text-center pb-2">
                  <button
                    type="button"
                    disabled={loadingOlder}
                    onClick={() => void handleLoadOlder()}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 cursor-pointer"
                  >
                    <ChevronUp className="h-3.5 w-3.5" />
                    {loadingOlder ? 'Yükleniyor...' : 'Daha eski mesajları yükle'}
                  </button>
                </div>
              )}

              {loading ? (
                <div className="py-12 text-center text-xs text-slate-500">Mesajlar yükleniyor...</div>
              ) : messages.length === 0 ? (
                <div className="py-16 text-center space-y-2">
                  <MessageSquare className="mx-auto h-7 w-7 text-slate-300 dark:text-slate-700" />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Bu kanalda henüz mesaj yok. İlk mesajı aşağıdan gönderebilirsiniz.
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isOwn =
                    msg.sender_role === viewerRole &&
                    msg.sender_email.toLowerCase() === (profile?.email ?? '').toLowerCase();
                  const isSameSide = msg.sender_role === viewerRole;

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isSameSide ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm shadow-2xs ${
                          isSameSide
                            ? 'rounded-br-sm bg-sky-600 text-white'
                            : 'rounded-bl-sm border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100'
                        }`}
                      >
                        <div
                          className={`mb-1 flex items-center gap-1.5 text-[11px] font-semibold ${
                            isSameSide ? 'text-sky-100' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <span>{isOwn ? 'Siz' : msg.sender_name}</span>
                          <span className="opacity-75">
                            ({msg.sender_role === 'super_admin' ? 'Süper Admin' : 'Kaptan'})
                          </span>
                        </div>
                        <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.content}</p>
                        <div
                          className={`mt-1 text-right text-[10px] ${
                            isSameSide ? 'text-sky-100/80' : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {new Date(msg.created_at).toLocaleString('tr-TR', {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            <form
              onSubmit={handleSend}
              className="border-t border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <textarea
                    rows={2}
                    maxLength={MAX_LENGTH}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Mesajınızı yazın... (Göndermek için Enter, alt satır için Shift+Enter)"
                    className="w-full resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                    <span>Yalnızca düz metin desteklenir.</span>
                    <span className={draft.length > 900 ? 'text-amber-600 font-medium' : ''}>
                      {draft.length}/{MAX_LENGTH}
                    </span>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={!draft.trim() || sending}
                  className="mb-5 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sending ? '...' : 'Gönder'}
                </button>
              </div>
            </form>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
            Mesajlaşmak için soldan bir takım seçin.
          </div>
        )}
      </div>
    </div>
  );
}
