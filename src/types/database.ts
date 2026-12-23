export const MEMBER_ROLE_GROUPS = [
  {
    label: 'Yönetim / Genel',
    roles: ['Takım Kaptanı', 'Kaptan Yardımcısı', 'Üye'],
  },
  {
    label: 'Birim Başkanları',
    roles: [
      'Mekanik Birim Başkanı',
      'Elektronik Birim Başkanı',
      'Yazılım Birim Başkanı',
      'Bilgisayar Birim Başkanı',
      'Analiz Birim Başkanı',
      'Sponsorluk Başkanı',
    ],
  },
  {
    label: 'Birim Üyeleri',
    roles: [
      'Mekanik Birimi',
      'Elektronik Birimi',
      'Yazılım Birimi',
      'Bilgisayar Birimi',
      'Analiz Birimi',
      'Sponsorluk Birimi',
    ],
  },
] as const;

export const MEMBER_ROLES = [
  'Takım Kaptanı',
  'Kaptan Yardımcısı',
  'Üye',
  'Mekanik Birim Başkanı',
  'Elektronik Birim Başkanı',
  'Yazılım Birim Başkanı',
  'Bilgisayar Birim Başkanı',
  'Analiz Birim Başkanı',
  'Sponsorluk Başkanı',
  'Mekanik Birimi',
  'Elektronik Birimi',
  'Yazılım Birimi',
  'Bilgisayar Birimi',
  'Analiz Birimi',
  'Sponsorluk Birimi',
] as const;

export type MemberRole = (typeof MEMBER_ROLES)[number];

export const TEAM_STATUSES = ['Aktif', 'Pasif', 'Belirsiz'] as const;
export type TeamStatus = (typeof TEAM_STATUSES)[number];

export type AccessRole = 'super_admin' | 'captain' | 'member' | 'unauthorized';

export interface UserCapabilities {
  email: string;
  full_name: string;
  role: AccessRole;
  is_authorized: boolean;
  is_founder: boolean;
  can_manage_admins: boolean;
  is_full_super_admin: boolean;
  is_standard_super_admin: boolean;
  is_any_super_admin: boolean;
  captain_team_ids: string[];
  member_team_ids: string[];
  all_affiliated_team_ids: string[];
  primary_super_admin_name: string;
}

export type AccessProfile = UserCapabilities;

export interface SuperAdmin {
  id: string;
  full_name: string;
  email: string;
  is_founder: boolean;
  can_manage_admins: boolean;
  created_at: string;
}

export interface SuperAdminContact {
  full_name: string;
  email: string;
  is_founder: boolean;
}

export type AdminChangeActionType =
  | 'add_admin'
  | 'remove_admin'
  | 'grant_full_admin'
  | 'revoke_full_admin';

export type AdminChangeRequestStatus = 'pending' | 'approved' | 'rejected';

export interface AdminChangeRequest {
  id: string;
  action_type: AdminChangeActionType;
  target_email: string;
  target_full_name: string;
  requested_by_email: string;
  requested_by_name: string;
  note: string | null;
  status: AdminChangeRequestStatus;
  decided_by_email: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  created_at: string;
}

export interface AdminAuditLog {
  id: string;
  event_type: string;
  actor_email: string;
  actor_name: string;
  target_email: string | null;
  target_name: string | null;
  details: string | null;
  created_at: string;
}

export interface Team {
  id: string;
  name: string;
  category: string;
  status: TeamStatus;
  contact_note: string | null;
  drive_file_id: string | null;
  drive_file_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface Member {
  id: string;
  team_id: string;
  full_name: string;
  role: MemberRole;
  phone: string | null;
  email: string | null;
  secondary_email?: string | null;
  student_no: string | null;
  department: string | null;
  isg_status: boolean | null;
  isg_form_link: string | null;
  /** Yalnızca Süper Admin görünümünde member_private_info tablosundan yüklenir */
  tc_no?: string | null;
  is_self?: boolean;
  created_at: string;
  updated_at: string;
}

export interface FormerMember {
  id: string;
  full_name: string;
  tc_no: string | null;
  role: string;
  phone: string | null;
  email: string | null;
  secondary_email?: string | null;
  student_no: string | null;
  department: string | null;
  isg_status: boolean;
  isg_form_link: string | null;
  team_id: string | null;
  team_name: string;
  team_category: string;
  season_name?: string;
  joined_at: string;
  left_at: string;
  removed_by_email: string;
}

export type ConversationType = 'direct' | 'team_group' | 'super_admin_group';

export interface ConversationSummary {
  id: string;
  type: ConversationType;
  team_id: string | null;
  team_name: string | null;
  is_archived: boolean;
  archived_reason: string | null;
  last_message_at: string;
  last_message_preview: string;
  last_read_at: string;
  cleared_at: string | null;
  unread_count: number;
  other_email: string | null;
  other_name: string | null;
  other_role: string | null;
  participant_count: number;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_email: string;
  sender_name: string;
  content: string;
  is_deleted: boolean;
  created_at: string;
}

export interface MessageableContact {
  email: string;
  full_name: string;
  role_group: 'admin' | 'captain' | 'member';
  role_label: string;
  team_id: string | null;
  team_name: string | null;
}

export type ErrorFeedbackReportType = 'system_error' | 'user_feedback';

export interface ErrorFeedbackReport {
  id: string;
  report_type: ErrorFeedbackReportType;
  reporter_email: string;
  reporter_name: string | null;
  reporter_role: string | null;
  context_page: string;
  error_details: string | null;
  user_note: string | null;
  is_read: boolean;
  is_resolved: boolean;
  created_at: string;
}

export interface ClubNote {
  id: string;
  title: string;
  content: string;
  updated_at: string;
}

export interface AppSetting {
  key: string;
  value: string | null;
  updated_at: string;
}

export type ChangeRequestStatus = 'pending' | 'partially_resolved' | 'approved' | 'rejected';
export type ChangeItemStatus = 'pending' | 'approved' | 'rejected';
export type ChangeEntityType = 'team' | 'member';
export type ChangeActionType = 'create' | 'update' | 'delete';

export interface ChangeRequestItem {
  id: string;
  request_id: string;
  entity_type: ChangeEntityType;
  action_type: ChangeActionType;
  target_id: string | null;
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown> | null;
  item_status: ChangeItemStatus;
  resolved_at: string | null;
}

export interface ChangeRequest {
  id: string;
  team_id: string;
  submitted_by_email: string;
  submitted_by_name: string;
  submission_note: string | null;
  status: ChangeRequestStatus;
  created_at: string;
  resolved_at: string | null;
  resolved_by_email: string | null;
  team?: { name: string } | null;
  items?: ChangeRequestItem[];
}

export interface DraftChangePayloadItem {
  entity_type: ChangeEntityType;
  action_type: ChangeActionType;
  target_id: string | null;
  after_data?: Record<string, unknown>;
}

export interface AcademicTerm {
  id: string;
  label: string;
  start_year: number;
  end_year: number;
  is_active: boolean;
  drive_folder_id: string | null;
  teams_drive_folder_id?: string | null;
  master_excel_drive_file_id: string | null;
  master_excel_drive_file_name?: string | null;
  former_members_excel_drive_file_id: string | null;
  former_members_excel_drive_file_name?: string | null;
  created_at: string;
  closed_at: string | null;
}

export interface TermSnapshotMember {
  id: string;
  full_name: string;
  role: string;
  phone: string | null;
  email: string | null;
  secondary_email?: string | null;
  student_no: string | null;
  department: string | null;
  isg_status: boolean;
  isg_form_link: string | null;
  tc_no: string | null;
  created_at: string;
}

export interface TermSnapshotTeam {
  id: string;
  name: string;
  category: string;
  status: TeamStatus;
  contact_note: string | null;
  drive_file_id: string | null;
  drive_file_name: string | null;
  member_count: number;
  isg_completed_count: number;
  captains: string[];
  members: TermSnapshotMember[];
}

export interface TermSnapshot {
  id: string;
  term_id: string;
  term_label: string;
  teams_snapshot: TermSnapshotTeam[];
  former_members_snapshot: FormerMember[];
  created_at: string;
  created_by_email: string;
}
