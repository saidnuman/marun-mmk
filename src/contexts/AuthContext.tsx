import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { getMyAccessProfile, setPreviewModeGuard } from '../lib/api';
import type { AccessProfile, Member, Team } from '../types/database';

export interface PreviewTarget {
  key: string;
  fullName: string;
  email: string;
  secondaryEmail?: string | null;
  allEmails?: string[];
  memberIds: string[];
  effectiveRole: 'super_admin' | 'captain' | 'member';
  isFounder?: boolean;
  canManageAdmins?: boolean;
  roleBadgeLabel: string;
  roleDetailLabel: string;
  teamNames: string[];
  captainTeamIds: string[];
  memberTeamIds: string[];
}

export interface PreviewDataSnapshot {
  teams: Team[];
  members: Member[];
}

interface AuthContextValue {
  session: Session | null;
  /** Effective profile (simulated user when in preview mode, otherwise realProfile) */
  profile: AccessProfile | null;
  /** Real authenticated profile from Supabase */
  realProfile: AccessProfile | null;
  isPreviewMode: boolean;
  previewTarget: PreviewTarget | null;
  previewData: PreviewDataSnapshot | null;
  startPreview: (target: PreviewTarget, data: PreviewDataSnapshot) => void;
  exitPreview: () => void;
  loading: boolean;
  error: string | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [realProfile, setRealProfile] = useState<AccessProfile | null>(null);
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [previewData, setPreviewData] = useState<PreviewDataSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const activeUserKeyRef = useRef<string | null>(null);

  const getSessionUserKey = (s: Session | null): string | null => {
    if (!s?.user) return null;
    return `${s.user.id}:${(s.user.email ?? '').trim().toLowerCase()}`;
  };

  const clearPreviewState = useCallback(() => {
    setPreviewModeGuard(false);
    setPreviewTarget(null);
    setPreviewData(null);
  }, []);

  const loadProfile = useCallback(
    async (currentSession: Session | null) => {
      if (!currentSession) {
        activeUserKeyRef.current = null;
        clearPreviewState();
        setRealProfile(null);
        setLoading(false);
        return;
      }
      try {
        setError(null);
        const accessProfile = await getMyAccessProfile();
        activeUserKeyRef.current = getSessionUserKey(currentSession);
        setRealProfile(accessProfile);
        if (accessProfile.role !== 'super_admin') {
          clearPreviewState();
        }
      } catch (err) {
        activeUserKeyRef.current = null;
        clearPreviewState();
        setError(err instanceof Error ? err.message : 'Rol bilgisi alınamadı.');
        setRealProfile(null);
      } finally {
        setLoading(false);
      }
    },
    [clearPreviewState],
  );

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth
      .getSession()
      .then(({ data, error: sessionErr }) => {
        if (!mounted) return;
        if (sessionErr) {
          setError(sessionErr.message);
          setLoading(false);
          return;
        }
        setSession(data.session);
        void loadProfile(data.session);
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : 'Oturum kontrolü başarısız.');
        setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;

      if (event === 'SIGNED_OUT' || !nextSession) {
        activeUserKeyRef.current = null;
        setSession(null);
        clearPreviewState();
        setRealProfile(null);
        setLoading(false);
        return;
      }

      const nextUserKey = getSessionUserKey(nextSession);
      setSession(nextSession);

      // Aynı kullanıcı için TOKEN_REFRESHED veya sekmeye dönünce tekrar tetiklenen
      // SIGNED_IN olaylarında loading=true yapma ve ana panel ağacını asla unmount etme.
      if (nextUserKey && activeUserKeyRef.current === nextUserKey) {
        return;
      }

      setLoading(true);
      void loadProfile(nextSession);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadProfile, clearPreviewState]);

  const signInWithGoogle = useCallback(async () => {
    setError(null);
    const redirectTo = `${window.location.origin}${window.location.pathname}`;
    const { error: authErr } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
      },
    });
    if (authErr) {
      setError(authErr.message);
    }
  }, []);

  const signOut = useCallback(async () => {
    activeUserKeyRef.current = null;
    clearPreviewState();
    await supabase.auth.signOut();
    setSession(null);
    setRealProfile(null);
  }, [clearPreviewState]);

  const refreshProfile = useCallback(async () => {
    await loadProfile(session);
  }, [loadProfile, session]);

  const startPreview = useCallback(
    (target: PreviewTarget, data: PreviewDataSnapshot) => {
      if (realProfile?.role !== 'super_admin') return;
      // Only Founder can preview another Super Admin
      if (target.effectiveRole === 'super_admin' && !realProfile.is_founder) return;
      // Strip tc_no completely when previewing non-full-super-admin roles (including Standard Super Admin)
      const targetCanSeeTc =
        target.effectiveRole === 'super_admin' &&
        (Boolean(target.isFounder) || Boolean(target.canManageAdmins));
      const sanitizedMembers: Member[] = targetCanSeeTc
        ? data.members
        : data.members.map((m) => {
            const { tc_no: _omitted, ...safe } = m;
            return safe;
          });
      setPreviewModeGuard(true);
      setPreviewTarget(target);
      setPreviewData({
        teams: data.teams,
        members: sanitizedMembers,
      });
    },
    [realProfile],
  );

  const exitPreview = useCallback(() => {
    clearPreviewState();
  }, [clearPreviewState]);

  const isPreviewMode = realProfile?.role === 'super_admin' && previewTarget !== null;

  const profile = useMemo<AccessProfile | null>(() => {
    if (!realProfile) return null;
    if (realProfile.role === 'super_admin' && previewTarget) {
      return {
        role: previewTarget.effectiveRole,
        email: previewTarget.email,
        full_name: previewTarget.fullName,
        is_founder: previewTarget.effectiveRole === 'super_admin' ? Boolean(previewTarget.isFounder) : false,
        can_manage_admins:
          previewTarget.effectiveRole === 'super_admin' ? Boolean(previewTarget.canManageAdmins) : false,
        captain_team_ids: previewTarget.captainTeamIds,
        member_team_ids: previewTarget.memberTeamIds,
        primary_super_admin_name: realProfile.primary_super_admin_name,
      };
    }
    return realProfile;
  }, [realProfile, previewTarget]);

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        realProfile,
        isPreviewMode,
        previewTarget,
        previewData,
        startPreview,
        exitPreview,
        loading,
        error,
        signInWithGoogle,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
