import { supabase } from './supabase';
import { normalizeMemberEmails } from './emailUtils';
import type {
  AcademicTerm,
  AccessProfile,
  AdminAuditLog,
  AdminChangeRequest,
  ChangeRequest,
  ChatMessage,
  ClubNote,
  ConversationSummary,
  DraftChangePayloadItem,
  ErrorFeedbackReport,
  ErrorFeedbackReportType,
  FormerMember,
  Member,
  MemberRole,
  MessageableContact,
  SuperAdmin,
  SuperAdminContact,
  Team,
  TeamStatus,
  TermSnapshot,
  UserCapabilities,
} from '../types/database';

export const PREVIEW_SIMULATED_TOAST =
  'Önizleme modundasınız: Bu işlem simüle edildi, veritabanına kaydedilmedi.';

let previewModeActive = false;
let cachedSuperAdminContacts: SuperAdminContact[] | null = null;

const TEAM_COLS = 'id, name, category, status, contact_note, drive_file_id, drive_file_name, created_at, updated_at';
const MEMBER_COLS = 'id, team_id, full_name, role, phone, email, secondary_email, student_no, department, isg_status, isg_form_link, created_at, updated_at';
const SUPER_ADMIN_COLS = 'id, full_name, email, is_founder, can_manage_admins, created_at';
const CLUB_NOTE_COLS = 'id, title, content, updated_at';
const ADMIN_REQ_COLS = 'id, action_type, target_email, target_full_name, requested_by_email, requested_by_name, note, status, decided_by_email, decided_by_name, decided_at, created_at';
const AUDIT_LOG_COLS = 'id, event_type, actor_email, actor_name, target_email, target_name, details, created_at';
const CHANGE_REQ_ITEM_COLS = 'id, request_id, entity_type, action_type, target_id, before_data, after_data, item_status, resolved_at';
const CHANGE_REQ_COLS = `id, team_id, submitted_by_email, submitted_by_name, submission_note, status, created_at, resolved_at, resolved_by_email`;
const ACADEMIC_TERM_COLS = 'id, label, start_year, end_year, is_active, drive_folder_id, teams_drive_folder_id, master_excel_drive_file_id, master_excel_drive_file_name, former_members_excel_drive_file_id, former_members_excel_drive_file_name, created_at, closed_at';
const ERROR_REPORT_COLS = 'id, report_type, reporter_email, reporter_name, reporter_role, context_page, error_details, user_note, is_read, is_resolved, created_at';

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

function normalizeCapabilities(raw: Record<string, unknown>): UserCapabilities {
  const email = String(raw.email ?? '').trim().toLowerCase();
  const isFounder = Boolean(raw.is_founder) || email === 'saidnumancaliskan1@gmail.com';
  const isFullAdmin =
    Boolean(raw.is_full_super_admin) || isFounder || Boolean(raw.can_manage_admins);
  const roleStr = String(raw.role ?? 'unauthorized') as UserCapabilities['role'];
  const isAnyAdmin =
    Boolean(raw.is_any_super_admin) || isFullAdmin || roleStr === 'super_admin';
  const isStdAdmin =
    Boolean(raw.is_standard_super_admin) || (isAnyAdmin && !isFullAdmin);

  const captainTeamIds = Array.isArray(raw.captain_team_ids)
    ? (raw.captain_team_ids as string[])
    : [];
  const rawMemberTeamIds = Array.isArray(raw.member_team_ids)
    ? (raw.member_team_ids as string[])
    : [];
  const capSet = new Set(captainTeamIds);
  const memberOnlyTeamIds = rawMemberTeamIds.filter((id) => !capSet.has(id));
  const allAffiliated = Array.isArray(raw.all_affiliated_team_ids)
    ? (raw.all_affiliated_team_ids as string[])
    : Array.from(new Set([...captainTeamIds, ...rawMemberTeamIds]));

  const isAuthorized =
    raw.is_authorized !== undefined
      ? Boolean(raw.is_authorized)
      : isAnyAdmin || allAffiliated.length > 0;

  return {
    email,
    full_name: String(raw.full_name ?? ''),
    role: isAnyAdmin
      ? 'super_admin'
      : captainTeamIds.length > 0
        ? 'captain'
        : allAffiliated.length > 0
          ? 'member'
          : 'unauthorized',
    is_authorized: isAuthorized,
    is_founder: isFounder,
    can_manage_admins: isFullAdmin,
    is_full_super_admin: isFullAdmin,
    is_standard_super_admin: isStdAdmin,
    is_any_super_admin: isAnyAdmin,
    captain_team_ids: captainTeamIds,
    member_team_ids: memberOnlyTeamIds,
    all_affiliated_team_ids: allAffiliated,
    primary_super_admin_name: String(raw.primary_super_admin_name ?? ''),
  };
}

export async function getMyCapabilities(): Promise<UserCapabilities> {
  const { data, error } = await supabase.rpc('get_my_capabilities');
  if (error) {
    // v7/v6 veritabanlarında güvenli geri dönüş
    const fallback = await supabase.rpc('get_my_access_profile');
    if (fallback.error) throw new Error(fallback.error.message);
    return normalizeCapabilities((fallback.data ?? {}) as Record<string, unknown>);
  }
  return normalizeCapabilities((data ?? {}) as Record<string, unknown>);
}

export async function getMyAccessProfile(): Promise<AccessProfile> {
  return getMyCapabilities();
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
    .select(TEAM_COLS)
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

export async function fetchAllMembersAdmin(includeTcNo = false): Promise<Member[]> {
  const membersPromise = supabase
    .from('members')
    .select(MEMBER_COLS)
    .order('full_name', { ascending: true });

  if (!includeTcNo) {
    const membersRes = await membersPromise;
    if (membersRes.error) throw new Error(membersRes.error.message);
    return (membersRes.data ?? []) as Member[];
  }

  const [membersRes, privateRes] = await Promise.all([
    membersPromise,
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
    .select(TEAM_COLS)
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
    .select(TEAM_COLS)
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
    .select(MEMBER_COLS)
    .single();
  if (error) throw new Error(error.message);

  const member = data as Member;
  if (input.tc_no !== undefined) {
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
    payload.email = normalizedEmails.email;
    payload.secondary_email = normalizedEmails.secondary_email;
  }

  const { data, error } = await supabase
    .from('members')
    .update(payload)
    .eq('id', memberId)
    .select(MEMBER_COLS)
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

// Former Members Archive (Safe RPC: tc_no is NULL for Standard Super Admin)
export async function fetchFormerMembers(): Promise<FormerMember[]> {
  const { data, error } = await supabase.rpc('get_former_members_safe');
  if (error) throw new Error(error.message);
  return (data ?? []) as FormerMember[];
}

// ============================================================================
// v7 İZOLE & GRUPLU MESAJLAŞMA API (Sıfır N+1, Keyset Pagination)
// ============================================================================

export async function fetchMyConversations(
  previewEmail?: string | null,
): Promise<ConversationSummary[]> {
  const { data, error } = await supabase.rpc('get_my_conversations', {
    p_preview_email: previewEmail?.trim().toLowerCase() || null,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as ConversationSummary[];
}

export async function fetchConversationMessages(
  conversationId: string,
  options?: { before?: string; limit?: number; previewEmail?: string | null },
): Promise<{ messages: ChatMessage[]; hasMore: boolean }> {
  const pageSize = options?.limit ?? 30;
  const { data, error } = await supabase.rpc('get_conversation_messages', {
    p_conversation_id: conversationId,
    p_before: options?.before ?? null,
    p_limit: pageSize + 1,
    p_preview_email: options?.previewEmail?.trim().toLowerCase() || null,
  });
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as ChatMessage[];
  const hasMore = rows.length > pageSize;
  const page = hasMore ? rows.slice(0, pageSize) : rows;
  return {
    messages: page.reverse(),
    hasMore,
  };
}

export async function fetchMessageableContacts(): Promise<MessageableContact[]> {
  const { data, error } = await supabase.rpc('get_messageable_contacts');
  if (error) throw new Error(error.message);
  return (data ?? []) as MessageableContact[];
}

export async function startOrGetDirectConversation(
  targetEmail: string,
  teamId?: string | null,
): Promise<string> {
  assertNotPreviewMode();
  const { data, error } = await supabase.rpc('start_or_get_direct_conversation', {
    p_target_email: targetEmail.trim().toLowerCase(),
    p_team_id: teamId || null,
  });
  if (error) throw new Error(error.message);
  return String(data);
}

export async function sendConversationMessage(
  conversationId: string,
  content: string,
): Promise<ChatMessage> {
  assertNotPreviewMode();
  const { data, error } = await supabase.rpc('send_conversation_message', {
    p_conversation_id: conversationId,
    p_content: content,
  });
  if (error) throw new Error(error.message);
  return data as ChatMessage;
}

export async function markConversationRead(conversationId: string): Promise<void> {
  if (previewModeActive) return;
  const { error } = await supabase.rpc('mark_conversation_read', {
    p_conversation_id: conversationId,
  });
  if (error) throw new Error(error.message);
}

export async function clearConversationForMe(conversationId: string): Promise<void> {
  assertNotPreviewMode();
  const { error } = await supabase.rpc('clear_conversation_for_me', {
    p_conversation_id: conversationId,
  });
  if (error) throw new Error(error.message);
}

export async function deleteOwnMessage(messageId: string): Promise<void> {
  assertNotPreviewMode();
  const { error } = await supabase.rpc('delete_own_message', {
    p_message_id: messageId,
  });
  if (error) throw new Error(error.message);
}

export async function founderDeleteConversation(conversationId: string): Promise<void> {
  assertNotPreviewMode();
  const { error } = await supabase.rpc('founder_delete_conversation', {
    p_conversation_id: conversationId,
  });
  if (error) throw new Error(error.message);
}

// ============================================================================
// v7 GLOBAL HATA & GERİ BİLDİRİM API (error_feedback_reports)
// ============================================================================

export async function submitErrorFeedbackReport(params: {
  reportType: ErrorFeedbackReportType;
  contextPage: string;
  errorDetails?: string | null;
  userNote?: string | null;
}): Promise<string> {
  assertNotPreviewMode();
  const { data, error } = await supabase.rpc('submit_error_feedback_report', {
    p_report_type: params.reportType,
    p_context_page: params.contextPage.trim() || 'Genel',
    p_error_details: params.errorDetails?.trim().slice(0, 1500) || null,
    p_user_note: params.userNote?.trim().slice(0, 1500) || null,
  });
  if (error) throw new Error(error.message);
  return String(data);
}

export async function fetchErrorFeedbackReports(): Promise<ErrorFeedbackReport[]> {
  const { data, error } = await supabase
    .from('error_feedback_reports')
    .select(ERROR_REPORT_COLS)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return (data ?? []) as ErrorFeedbackReport[];
}

export async function updateErrorFeedbackReportStatus(
  reportId: string,
  patch: { is_read?: boolean; is_resolved?: boolean },
): Promise<void> {
  assertNotPreviewMode();
  const { error } = await supabase
    .from('error_feedback_reports')
    .update(patch)
    .eq('id', reportId);
  if (error) throw new Error(error.message);
}

export async function deleteErrorFeedbackReport(reportId: string): Promise<void> {
  assertNotPreviewMode();
  const { error } = await supabase
    .from('error_feedback_reports')
    .delete()
    .eq('id', reportId);
  if (error) throw new Error(error.message);
}

// Club Notes (Super Admin only)
export async function fetchClubNotes(): Promise<ClubNote[]> {
  const { data, error } = await supabase
    .from('club_notes')
    .select(CLUB_NOTE_COLS)
    .order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as ClubNote[];
}

export async function createClubNote(title: string, content: string): Promise<ClubNote> {
  assertNotPreviewMode();
  const { data, error } = await supabase
    .from('club_notes')
    .insert({ title: title.trim(), content })
    .select(CLUB_NOTE_COLS)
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
    .select(CLUB_NOTE_COLS)
    .single();
  if (error) throw new Error(error.message);
  return data as ClubNote;
}

export async function deleteClubNote(id: string): Promise<void> {
  assertNotPreviewMode();
  const { error } = await supabase.from('club_notes').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// Super Admins Management (Super Admin only — v4/v7 Quotas, Approval Pool, Audit Log)
export async function fetchSuperAdmins(): Promise<SuperAdmin[]> {
  const { data, error } = await supabase
    .from('super_admins')
    .select(SUPER_ADMIN_COLS)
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
    .select(ADMIN_REQ_COLS)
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
    .select(AUDIT_LOG_COLS)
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
    .select(`${CHANGE_REQ_COLS}, team:teams(name), items:change_request_items(${CHANGE_REQ_ITEM_COLS})`)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as ChangeRequest[];
}

export async function fetchTeamOpenRequest(teamId: string): Promise<ChangeRequest | null> {
  const { data, error } = await supabase
    .from('change_requests')
    .select(`${CHANGE_REQ_COLS}, items:change_request_items(${CHANGE_REQ_ITEM_COLS})`)
    .eq('team_id', teamId)
    .is('resolved_at', null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as unknown as ChangeRequest | null) ?? null;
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

// Academic Terms & Term Snapshots (Safe RPC for snapshots: tc_no stripped for Standard Admin)
export async function fetchAcademicTerms(): Promise<AcademicTerm[]> {
  const { data, error } = await supabase
    .from('academic_terms')
    .select(ACADEMIC_TERM_COLS)
    .order('start_year', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as AcademicTerm[];
}

export async function fetchTermSnapshots(): Promise<TermSnapshot[]> {
  const { data, error } = await supabase.rpc('get_term_snapshots_safe');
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
    .select(ACADEMIC_TERM_COLS)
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
