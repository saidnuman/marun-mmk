import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { getMyAccessProfile, setPreviewModeGuard } from '../lib/api';
import type { AccessProfile, Member, Team } from '../types/database';

export interface PreviewTarget {
  key: string;
  fullName: string;
  email: string;
  memberIds: string[];
  effectiveRole: 'captain' | 'member';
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

  const clearPreviewState = useCallback(() => {
    setPreviewModeGuard(false);
    setPreviewTarget(null);
    setPreviewData(null);
  }, []);

  const loadProfile = useCallback(
    async (currentSession: Session | null) => {
      if (!currentSession) {
        clearPreviewState();
        setRealProfile(null);
        setLoading(false);
        return;
      }
      try {
        setError(null);
        const accessProfile = await getMyAccessProfile();
        setRealProfile(accessProfile);
        if (accessProfile.role !== 'super_admin') {
          clearPreviewState();
        }
      } catch (err) {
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
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      setLoading(true);
      void loadProfile(nextSession);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadProfile]);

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
      // Strip tc_no completely before storing in preview state
      const sanitizedMembers: Member[] = data.members.map((m) => {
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
