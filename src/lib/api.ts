import { supabase } from './supabase';
import { normalizeMemberEmails } from './emailUtils';
import type {
  AcademicTerm,
  AccessProfile,
  AdminAuditLog,
  AdminChangeRequest,
  AdminDirectMessage,
  ChangeRequest,
  ClubNote,
  DraftChangePayloadItem,
  FormerMember,
  Member,
  MemberRole,
  SuperAdmin,
  SuperAdminContact,
  Team,
  TeamMessage,
  TeamStatus,
  TermSnapshot,
} from '../types/database';

export const PREVIEW_SIMULATED_TOAST =
  'Önizleme modundasınız: Bu işlem simüle edildi, veritabanına kaydedilmedi.';

let previewModeActive = false;
let cachedSuperAdminContacts: SuperAdminContact[] | null = null;

export function setPreviewModeGuard(active: boolean): void {
  previewModeActive = active;
}

export function isPreviewModeActive(): boolean {
  return previewModeActive;
}

function assertNotPreviewMode(): void {
  if (previewModeActive) {
    throw new Error(PREVIEW_SIMULATED_TOAST);
  }
}

export async function getMyAccessProfile(): Promise<AccessProfile> {
  const { data, error } = await supabase.rpc('get_my_access_profile');
  if (error) throw new Error(error.message);
  return data as AccessProfile;
}

export function invalidateSuperAdminContactsCache(): void {
  cachedSuperAdminContacts = null;
}

export async function fetchSuperAdminContacts(): Promise<SuperAdminContact[]> {
  if (cachedSuperAdminContacts) {
    return cachedSuperAdminContacts;
  }
  const { data, error } = await supabase.rpc('get_super_admin_contacts');
  if (error) throw new Error(error.message);
  const contacts = (data ?? []) as SuperAdminContact[];
  cachedSuperAdminContacts = contacts;
  return contacts;
}

export async function fetchTeams(): Promise<Team[]> {
  const { data, error } = await supabase
    .from('teams')
    .select('*')
    .order('name', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as Team[];
}

export async function fetchTeamMembersSafe(teamId: string): Promise<Member[]> {
  const { data, error } = await supabase.rpc('get_team_members_safe', {
    p_team_id: teamId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as Member[];
}

export async function fetchAllMembersAdmin(): Promise<Member[]> {
  const [membersRes, privateRes] = await Promise.all([
    supabase.from('members').select('*').order('full_name', { ascending: true }),
    supabase.from('member_private_info').select('member_id, tc_no'),
  ]);

  if (membersRes.error) throw new Error(membersRes.error.message);
  if (privateRes.error) throw new Error(privateRes.error.message);

  const tcMap = new Map<string, string | null>();
  for (const row of privateRes.data ?? []) {
    tcMap.set(row.member_id as string, (row.tc_no as string | null) ?? null);
  }

  return ((membersRes.data ?? []) as Member[]).map((m) => ({
    ...m,
    tc_no: tcMap.get(m.id) ?? null,
  }));
}

export async function createTeam(input: {
  name: string;
  category: string;
  status: TeamStatus;
  contact_note?: string | null;
}): Promise<Team> {
  assertNotPreviewMode();
  const { data, error } = await supabase
    .from('teams')
    .insert({
      name: input.name.trim(),
      category: input.category.trim(),
      status: input.status,
      contact_note: input.contact_note?.trim() || null,
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as Team;
}

export async function updateTeam(
  teamId: string,
  input: Partial<Pick<Team, 'name' | 'category' | 'status' | 'contact_note' | 'drive_file_id' | 'drive_file_name'>>,
): Promise<Team> {
  assertNotPreviewMode();
  const { data, error } = await supabase
    .from('teams')
    .update(input)
    .eq('id', teamId)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as Team;
}

export async function deleteTeam(teamId: string): Promise<void> {
  assertNotPreviewMode();
  const { error } = await supabase.from('teams').delete().eq('id', teamId);
  if (error) throw new Error(error.message);
}

export async function createMemberAdmin(input: {
  team_id: string;
  full_name: string;
  role: MemberRole;
  phone?: string | null;
  email?: string | null;
  secondary_email?: string | null;
  student_no?: string | null;
  department?: string | null;
  isg_status?: boolean;
  isg_form_link?: string | null;
  tc_no?: string | null;
}): Promise<Member> {
  assertNotPreviewMode();
  const normalizedEmails = normalizeMemberEmails(input.email, input.secondary_email);
  const { data, error } = await supabase
    .from('members')
    .insert({
      team_id: input.team_id,
      full_name: input.full_name.trim(),
      role: input.role,
      phone: input.phone?.trim() || null,
      email: normalizedEmails.email,
      secondary_email: normalizedEmails.secondary_email,
      student_no: input.student_no?.trim() || null,
      department: input.department?.trim() || null,
      isg_status: Boolean(input.isg_status),
      isg_form_link: input.isg_form_link?.trim() || null,
    })
    .select()
    .single();
  if (error) throw new Error(error.message);

  const member = data as Member;
  const cleanTc = input.tc_no?.trim() || null;

  if (cleanTc) {
    const { error: tcErr } = await supabase
      .from('member_private_info')
      .upsert({ member_id: member.id, tc_no: cleanTc }, { onConflict: 'member_id' });
    if (tcErr) throw new Error(tcErr.message);
    member.tc_no = cleanTc;
  } else {
    member.tc_no = null;
  }

  return member;
}

export async function updateMemberAdmin(
  memberId: string,
  input: Partial<{
    full_name: string;
    role: MemberRole;
    phone: string | null;
    email: string | null;
    secondary_email: string | null;
    student_no: string | null;
    department: string | null;
    isg_status: boolean;
    isg_form_link: string | null;
    tc_no: string | null;
  }>,
): Promise<Member> {
  assertNotPreviewMode();
  const { tc_no, ...memberFields } = input;
  const payload = { ...memberFields };

  if (payload.email !== undefined || payload.secondary_email !== undefined) {
    const normalizedEmails = normalizeMemberEmails(
      payload.email ?? null,
      payload.secondary_email ?? null,
    );
    if (payload.email !== undefined || payload.secondary_email !== undefined) {
      payload.email = normalizedEmails.email;
      payload.secondary_email = normalizedEmails.secondary_email;
    }
  }

  const { data, error } = await supabase
    .from('members')
    .update(payload)
    .eq('id', memberId)
    .select()
    .single();
  if (error) throw new Error(error.message);

  const member = data as Member;

  if (tc_no !== undefined) {
    const cleanTc = tc_no?.trim() || null;
    if (cleanTc) {
      const { error: tcErr } = await supabase
        .from('member_private_info')
        .upsert({ member_id: memberId, tc_no: cleanTc }, { onConflict: 'member_id' });
      if (tcErr) throw new Error(tcErr.message);
      member.tc_no = cleanTc;
    } else {
      const { error: tcErr } = await supabase
        .from('member_private_info')
        .delete()
        .eq('member_id', memberId);
      if (tcErr) throw new Error(tcErr.message);
      member.tc_no = null;
    }
  }

  return member;
}

export async function deleteMemberAdmin(memberId: string): Promise<void> {
  assertNotPreviewMode();
  const { error } = await supabase.rpc('archive_and_delete_member', {
    p_member_id: memberId,
  });
  if (error) throw new Error(error.message);
}

// Former Members Archive (Super Admin only)
export async function fetchFormerMembers(): Promise<FormerMember[]> {
  const { data, error } = await supabase
    .from('former_members')
    .select('*')
    .order('left_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as FormerMember[];
}

// Team Messages (Super Admin & Captains only)
export async function fetchTeamMessages(
  teamId: string,
  limit = 50,
  beforeCreatedAt?: string,
): Promise<{ messages: TeamMessage[]; hasMore: boolean }> {
  let query = supabase
    .from('team_messages')
    .select('*')
    .eq('team_id', teamId)
    .order('created_at', { ascending: false })
    .limit(limit + 1);

  if (beforeCreatedAt) {
    query = query.lt('created_at', beforeCreatedAt);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as TeamMessage[];
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  return {
    messages: page.reverse(),
    hasMore,
  };
}

export async function sendTeamMessage(
  teamId: string,
  content: string,
  recipientEmail?: string | null,
): Promise<TeamMessage> {
  assertNotPreviewMode();
  const { data, error } = await supabase.rpc('send_team_message', {
    p_team_id: teamId,
    p_content: content,
    p_recipient_email: recipientEmail?.trim().toLowerCase() || null,
  });
  if (error) throw new Error(error.message);
  return data as TeamMessage;
}

export async function markTeamMessagesRead(teamId: string): Promise<number> {
  if (previewModeActive) return 0;
  const { data, error } = await supabase.rpc('mark_team_messages_read', {
    p_team_id: teamId,
  });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

export async function fetchUnreadMessageCounts(
  viewerRole: 'super_admin' | 'captain',
): Promise<Record<string, number>> {
  const unreadCol = viewerRole === 'super_admin' ? 'read_by_admin' : 'read_by_captain';
  const { data, error } = await supabase
    .from('team_messages')
    .select('team_id')
    .eq(unreadCol, false);

  if (error) throw new Error(error.message);

  const counts: Record<string, number> = {};
  for (const row of data ?? []) {
    const tid = row.team_id as string;
    counts[tid] = (counts[tid] ?? 0) + 1;
  }
  return counts;
}

// Founder <-> Full Super Admin Direct Messages (v6)
export async function fetchAdminDirectMessages(
  adminEmail: string,
  limit = 60,
  beforeCreatedAt?: string,
): Promise<{ messages: AdminDirectMessage[]; hasMore: boolean }> {
  let query = supabase
    .from('admin_direct_messages')
    .select('*')
    .eq('admin_email', adminEmail.trim().toLowerCase())
    .order('created_at', { ascending: false })
    .limit(limit + 1);

  if (beforeCreatedAt) {
    query = query.lt('created_at', beforeCreatedAt);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as AdminDirectMessage[];
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  return {
    messages: page.reverse(),
    hasMore,
  };
}

export async function sendAdminDirectMessage(params: {
  content: string;
  targetAdminEmail?: string | null;
  isErrorReport?: boolean;
}): Promise<AdminDirectMessage> {
  assertNotPreviewMode();
  const { data, error } = await supabase.rpc('send_admin_direct_message', {
    p_content: params.content,
    p_target_admin_email: params.targetAdminEmail?.trim().toLowerCase() || null,
    p_is_error_report: Boolean(params.isErrorReport),
  });
  if (error) throw new Error(error.message);
  return data as AdminDirectMessage;
}

export async function markAdminDirectMessagesRead(adminEmail?: string | null): Promise<number> {
  if (previewModeActive) return 0;
  const { data, error } = await supabase.rpc('mark_admin_direct_messages_read', {
    p_admin_email: adminEmail?.trim().toLowerCase() || null,
  });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

export async function fetchUnreadAdminDirectMessageCounts(
  isFounder: boolean,
): Promise<Record<string, number>> {
  const unreadCol = isFounder ? 'read_by_founder' : 'read_by_admin';
  const { data, error } = await supabase
    .from('admin_direct_messages')
    .select('admin_email')
    .eq(unreadCol, false);

  if (error) return {};

  const counts: Record<string, number> = {};
  for (const row of data ?? []) {
    const email = String(row.admin_email ?? '').toLowerCase();
    if (!email) continue;
    counts[email] = (counts[email] ?? 0) + 1;
  }
  return counts;
}

// Club Notes (Super Admin only)
export async function fetchClubNotes(): Promise<ClubNote[]> {
  const { data, error } = await supabase
    .from('club_notes')
    .select('*')
    .order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as ClubNote[];
}

export async function createClubNote(title: string, content: string): Promise<ClubNote> {
  assertNotPreviewMode();
  const { data, error } = await supabase
    .from('club_notes')
    .insert({ title: title.trim(), content })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as ClubNote;
}

export async function updateClubNote(id: string, title: string, content: string): Promise<ClubNote> {
  assertNotPreviewMode();
  const { data, error } = await supabase
    .from('club_notes')
    .update({ title: title.trim(), content })
    .eq('id', id)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as ClubNote;
}

export async function deleteClubNote(id: string): Promise<void> {
  assertNotPreviewMode();
  const { error } = await supabase.from('club_notes').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// Super Admins Management (Super Admin only — v4 Hierarchy, Quotas, Approval Pool, Audit Log)
export async function fetchSuperAdmins(): Promise<SuperAdmin[]> {
  const { data, error } = await supabase
    .from('super_admins')
    .select('*')
    .order('is_founder', { ascending: false })
    .order('can_manage_admins', { ascending: false })
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as SuperAdmin[];
}

export async function adminAddSuperAdmin(params: {
  fullName: string;
  email: string;
  canManageAdmins?: boolean;
  note?: string | null;
}): Promise<{ mode: 'applied' | 'requested'; admin?: SuperAdmin; request?: AdminChangeRequest }> {
  assertNotPreviewMode();
  const { data, error } = await supabase.rpc('admin_add_super_admin', {
    p_full_name: params.fullName.trim(),
    p_email: params.email.trim().toLowerCase(),
    p_can_manage_admins: Boolean(params.canManageAdmins),
    p_note: params.note?.trim() || null,
  });
  if (error) throw new Error(error.message);
  invalidateSuperAdminContactsCache();
  return data as { mode: 'applied' | 'requested'; admin?: SuperAdmin; request?: AdminChangeRequest };
}

export async function adminRemoveSuperAdmin(
  adminId: string,
  note?: string | null,
): Promise<{ mode: 'applied' | 'requested'; removed_email?: string; request?: AdminChangeRequest }> {
  assertNotPreviewMode();
  const { data, error } = await supabase.rpc('admin_remove_super_admin', {
    p_admin_id: adminId,
    p_note: note?.trim() || null,
  });
  if (error) throw new Error(error.message);
  invalidateSuperAdminContactsCache();
  return data as { mode: 'applied' | 'requested'; removed_email?: string; request?: AdminChangeRequest };
}

export async function adminSetFullAdmin(
  adminId: string,
  canManageAdmins: boolean,
  note?: string | null,
): Promise<{ mode: 'applied' | 'requested'; admin?: SuperAdmin; request?: AdminChangeRequest }> {
  assertNotPreviewMode();
  const { data, error } = await supabase.rpc('admin_set_full_admin', {
    p_admin_id: adminId,
    p_can_manage_admins: canManageAdmins,
    p_note: note?.trim() || null,
  });
  if (error) throw new Error(error.message);
  invalidateSuperAdminContactsCache();
  return data as { mode: 'applied' | 'requested'; admin?: SuperAdmin; request?: AdminChangeRequest };
}

export async function fetchAdminChangeRequests(): Promise<AdminChangeRequest[]> {
  const { data, error } = await supabase
    .from('admin_change_requests')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as AdminChangeRequest[];
}

export async function resolveAdminChangeRequest(
  requestId: string,
  decision: 'approved' | 'rejected',
): Promise<AdminChangeRequest> {
  assertNotPreviewMode();
  const { data, error } = await supabase.rpc('resolve_admin_change_request', {
    p_request_id: requestId,
    p_decision: decision,
  });
  if (error) throw new Error(error.message);
  invalidateSuperAdminContactsCache();
  return data as AdminChangeRequest;
}

export async function fetchAdminAuditLogs(limit = 100): Promise<AdminAuditLog[]> {
  const { data, error } = await supabase
    .from('admin_audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []) as AdminAuditLog[];
}

// App Settings (Super Admin only)
export async function fetchAppSettings(): Promise<Record<string, string>> {
  const { data, error } = await supabase.from('app_settings').select('key, value');
  if (error) throw new Error(error.message);
  const map: Record<string, string> = {};
  for (const row of data ?? []) {
    map[row.key] = row.value ?? '';
  }
  return map;
}

export async function saveAppSetting(key: string, value: string): Promise<void> {
  assertNotPreviewMode();
  const { error } = await supabase
    .from('app_settings')
    .upsert({ key, value: value.trim() }, { onConflict: 'key' });
  if (error) throw new Error(error.message);
}

// Change Requests
export async function fetchChangeRequestsAdmin(): Promise<ChangeRequest[]> {
  const { data, error } = await supabase
    .from('change_requests')
    .select('*, team:teams(name), items:change_request_items(*)')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as ChangeRequest[];
}

export async function fetchTeamOpenRequest(teamId: string): Promise<ChangeRequest | null> {
  const { data, error } = await supabase
    .from('change_requests')
    .select('*, items:change_request_items(*)')
    .eq('team_id', teamId)
    .is('resolved_at', null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as ChangeRequest | null) ?? null;
}

export async function submitTeamChangeRequest(
  teamId: string,
  items: DraftChangePayloadItem[],
  submissionNote?: string | null,
): Promise<{ request_id: string; primary_super_admin_name: string }> {
  assertNotPreviewMode();
  const { data, error } = await supabase.rpc('submit_team_change_request', {
    p_team_id: teamId,
    p_items: items,
    p_submission_note: submissionNote?.trim() || null,
  });
  if (error) throw new Error(error.message);
  return data as { request_id: string; primary_super_admin_name: string };
}

export async function approveChangeRequestItems(
  requestId: string,
  decisions: Array<{ item_id: string; decision: 'approved' | 'rejected' }>,
): Promise<{
  request_id: string;
  status: string;
  pending_count: number;
  approved_count: number;
  rejected_count: number;
  closed: boolean;
}> {
  assertNotPreviewMode();
  const { data, error } = await supabase.rpc('approve_change_request_items', {
    p_request_id: requestId,
    p_decisions: decisions,
  });
  if (error) throw new Error(error.message);
  return data;
}

// Academic Terms & Term Snapshots (Super Admin only)
export async function fetchAcademicTerms(): Promise<AcademicTerm[]> {
  const { data, error } = await supabase
    .from('academic_terms')
    .select('*')
    .order('start_year', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as AcademicTerm[];
}

export async function fetchTermSnapshots(): Promise<TermSnapshot[]> {
  const { data, error } = await supabase
    .from('term_snapshots')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as TermSnapshot[];
}

export async function updateAcademicTermDriveIds(
  termId: string,
  patch: Partial<
    Pick<
      AcademicTerm,
      | 'drive_folder_id'
      | 'teams_drive_folder_id'
      | 'master_excel_drive_file_id'
      | 'master_excel_drive_file_name'
      | 'former_members_excel_drive_file_id'
      | 'former_members_excel_drive_file_name'
    >
  >,
): Promise<AcademicTerm> {
  assertNotPreviewMode();
  const { data, error } = await supabase
    .from('academic_terms')
    .update(patch)
    .eq('id', termId)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as AcademicTerm;
}

export async function transitionToNewAcademicTerm(params: {
  nextLabel: string;
  resetIsg: boolean;
  resetTeamStatus: boolean;
}): Promise<{
  closed_term_id: string;
  closed_term_label: string;
  snapshot_id: string;
  new_term: AcademicTerm;
}> {
  assertNotPreviewMode();
  const { data, error } = await supabase.rpc('transition_to_new_academic_term', {
    p_next_label: params.nextLabel.trim(),
    p_reset_isg: params.resetIsg,
    p_reset_team_status: params.resetTeamStatus,
  });
  if (error) throw new Error(error.message);
  return data as {
    closed_term_id: string;
    closed_term_label: string;
    snapshot_id: string;
    new_term: AcademicTerm;
  };
}
