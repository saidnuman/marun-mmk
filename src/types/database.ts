export const MEMBER_ROLES = [
  'Takım Kaptanı',
  'Kaptan Yardımcısı',
  'Üye',
  'Sponsorluk Başkanı',
  'Mekanik Birim Başkanı',
  'Elektronik Birim Başkanı',
  'Yazılım Birim Başkanı',
  'Bilgisayar Birim Başkanı',
] as const;

export type MemberRole = (typeof MEMBER_ROLES)[number];

export const TEAM_STATUSES = ['Aktif', 'Pasif', 'Belirsiz'] as const;
export type TeamStatus = (typeof TEAM_STATUSES)[number];

export type AccessRole = 'super_admin' | 'captain' | 'member' | 'unauthorized';

export interface AccessProfile {
  role: AccessRole;
  email: string;
  full_name: string;
  captain_team_ids: string[];
  member_team_ids: string[];
  primary_super_admin_name: string;
}

export interface SuperAdmin {
  id: string;
  full_name: string;
  email: string;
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
  student_no: string | null;
  department: string | null;
  isg_status: boolean | null;
  isg_form_link: string | null;
  is_self?: boolean;
  created_at: string;
  updated_at: string;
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
