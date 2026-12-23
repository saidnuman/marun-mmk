import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { getMyCapabilities, setPreviewModeGuard } from '../lib/api';
import type { AccessProfile, Member, Team, UserCapabilities } from '../types/database';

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
  isFullSuperAdmin?: boolean;
  isStandardSuperAdmin?: boolean;
  isAnySuperAdmin?: boolean;
  roleBadgeLabel: string;
  roleDetailLabel: string;
  teamNames: string[];
  captainTeamIds: string[];
  memberTeamIds: string[];
  allAffiliatedTeamIds: string[];
}

export interface PreviewDataSnapshot {
  teams: Team[];
  members: Member[];
}

interface AuthContextValue {
  session: Session | null;
  /** Effective union capabilities (simulated user when in preview mode, otherwise realCapabilities) */
  capabilities: UserCapabilities | null;
  /** Real authenticated union capabilities from Supabase */
  realCapabilities: UserCapabilities | null;
  /** Effective profile alias (same object as capabilities) */
  profile: AccessProfile | null;
  /** Real authenticated profile alias (same object as realCapabilities) */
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
        const accessProfile = await getMyCapabilities();
        activeUserKeyRef.current = getSessionUserKey(currentSession);
        setRealProfile(accessProfile);
        if (!accessProfile.is_any_super_admin) {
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
    if (realProfile.is_any_super_admin && previewTarget) {
      const isAnyAdmin =
        Boolean(previewTarget.isAnySuperAdmin) || previewTarget.effectiveRole === 'super_admin';
      const isFounder = isAnyAdmin && Boolean(previewTarget.isFounder);
      const isFull =
        isAnyAdmin &&
        (isFounder || Boolean(previewTarget.isFullSuperAdmin) || Boolean(previewTarget.canManageAdmins));
      const isStd = isAnyAdmin && !isFull;
      const allAffiliated =
        previewTarget.allAffiliatedTeamIds.length > 0
          ? previewTarget.allAffiliatedTeamIds
          : Array.from(new Set([...previewTarget.captainTeamIds, ...previewTarget.memberTeamIds]));
      const capSet = new Set(previewTarget.captainTeamIds);
      const memberOnly = previewTarget.memberTeamIds.filter((id) => !capSet.has(id));

      return {
        role: isAnyAdmin
          ? 'super_admin'
          : previewTarget.captainTeamIds.length > 0
            ? 'captain'
            : allAffiliated.length > 0
              ? 'member'
              : 'unauthorized',
        email: previewTarget.email,
        full_name: previewTarget.fullName,
        is_authorized: isAnyAdmin || allAffiliated.length > 0,
        is_founder: isFounder,
        can_manage_admins: isFull,
        is_full_super_admin: isFull,
        is_standard_super_admin: isStd,
        is_any_super_admin: isAnyAdmin,
        captain_team_ids: previewTarget.captainTeamIds,
        member_team_ids: memberOnly,
        all_affiliated_team_ids: allAffiliated,
        primary_super_admin_name: realProfile.primary_super_admin_name,
      };
    }
    return realProfile;
  }, [realProfile, previewTarget]);

  return (
    <AuthContext.Provider
      value={{
        session,
        capabilities: profile,
        realCapabilities: realProfile,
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
