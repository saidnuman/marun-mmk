import { supabase } from './supabase';
import type {
  AccessProfile,
  ChangeRequest,
  ClubNote,
  DraftChangePayloadItem,
  Member,
  MemberRole,
  SuperAdmin,
  Team,
  TeamStatus,
} from '../types/database';

export async function getMyAccessProfile(): Promise<AccessProfile> {
  const { data, error } = await supabase.rpc('get_my_access_profile');
  if (error) throw new Error(error.message);
  return data as AccessProfile;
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
  const { data, error } = await supabase
    .from('members')
    .select('*')
    .order('full_name', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as Member[];
}

export async function createTeam(input: {
  name: string;
  category: string;
  status: TeamStatus;
  contact_note?: string | null;
}): Promise<Team> {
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
  const { error } = await supabase.from('teams').delete().eq('id', teamId);
  if (error) throw new Error(error.message);
}

export async function createMemberAdmin(input: {
  team_id: string;
  full_name: string;
  role: MemberRole;
  phone?: string | null;
  email?: string | null;
  student_no?: string | null;
  department?: string | null;
  isg_status?: boolean;
  isg_form_link?: string | null;
}): Promise<Member> {
  const { data, error } = await supabase
    .from('members')
    .insert({
      team_id: input.team_id,
      full_name: input.full_name.trim(),
      role: input.role,
      phone: input.phone?.trim() || null,
      email: input.email?.trim().toLowerCase() || null,
      student_no: input.student_no?.trim() || null,
      department: input.department?.trim() || null,
      isg_status: Boolean(input.isg_status),
      isg_form_link: input.isg_form_link?.trim() || null,
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as Member;
}

export async function updateMemberAdmin(
  memberId: string,
  input: Partial<{
    full_name: string;
    role: MemberRole;
    phone: string | null;
    email: string | null;
    student_no: string | null;
    department: string | null;
    isg_status: boolean;
    isg_form_link: string | null;
  }>,
): Promise<Member> {
  const payload = { ...input };
  if (typeof payload.email === 'string') {
    payload.email = payload.email.trim().toLowerCase() || null;
  }
  const { data, error } = await supabase
    .from('members')
    .update(payload)
    .eq('id', memberId)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as Member;
}

export async function deleteMemberAdmin(memberId: string): Promise<void> {
  const { error } = await supabase.from('members').delete().eq('id', memberId);
  if (error) throw new Error(error.message);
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
  const { data, error } = await supabase
    .from('club_notes')
    .insert({ title: title.trim(), content })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as ClubNote;
}

export async function updateClubNote(id: string, title: string, content: string): Promise<ClubNote> {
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
  const { error } = await supabase.from('club_notes').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// Super Admins Management (Super Admin only)
export async function fetchSuperAdmins(): Promise<SuperAdmin[]> {
  const { data, error } = await supabase
    .from('super_admins')
    .select('*')
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as SuperAdmin[];
}

export async function addSuperAdmin(fullName: string, email: string): Promise<SuperAdmin> {
  const { data, error } = await supabase
    .from('super_admins')
    .insert({
      full_name: fullName.trim(),
      email: email.trim().toLowerCase(),
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as SuperAdmin;
}

export async function deleteSuperAdmin(id: string): Promise<void> {
  const { error } = await supabase.from('super_admins').delete().eq('id', id);
  if (error) throw new Error(error.message);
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
): Promise<{ request_id: string; primary_super_admin_name: string }> {
  const { data, error } = await supabase.rpc('submit_team_change_request', {
    p_team_id: teamId,
    p_items: items,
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
  const { data, error } = await supabase.rpc('approve_change_request_items', {
    p_request_id: requestId,
    p_decisions: decisions,
  });
  if (error) throw new Error(error.message);
  return data;
}
