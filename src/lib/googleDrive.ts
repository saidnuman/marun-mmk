import type { AcademicTerm, FormerMember, Member, Team } from '../types/database';
import {
  buildFormerMembersWorkbook,
  buildSingleTeamWorkbook,
  buildSummaryWorkbook,
  workbookToXlsxBlob,
} from './exportExcel';
import { updateAcademicTermDriveIds, updateTeam } from './api';

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: { access_token?: string; error?: string; error_description?: string }) => void;
          }) => {
            requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
          };
        };
      };
    };
  }
}

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

let gisLoadedPromise: Promise<void> | null = null;
let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;

/**
 * Tam Google Drive klasör URL'si yapıştırılsa bile saf klasör ID'sini otomatik ayıklar.
 * Örn: https://drive.google.com/drive/folders/1AbCdEfGh?usp=sharing -> 1AbCdEfGh
 */
export function extractDriveFolderId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch?.[1]) {
    return folderMatch[1];
  }

  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParamMatch?.[1]) {
    return idParamMatch[1];
  }

  return trimmed.replace(/^\/+|\/+$/g, '');
}

function loadGisScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoadedPromise) return gisLoadedPromise;

  gisLoadedPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Google Identity Services betiği yüklenemedi.'));
    document.head.appendChild(script);
  });

  return gisLoadedPromise;
}

export async function requestDriveAccessToken(): Promise<string> {
  if (cachedAccessToken && Date.now() < cachedTokenExpiresAt) {
    return cachedAccessToken;
  }

  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    throw new Error(
      'VITE_GOOGLE_CLIENT_ID tanımlı değil. Google Drive senkronizasyonu için .env dosyasına ekleyin.',
    );
  }

  await loadGisScript();

  return new Promise<string>((resolve, reject) => {
    if (!window.google?.accounts?.oauth2) {
      reject(new Error('Google OAuth2 istemcisi başlatılamadı.'));
      return;
    }

    const tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || 'Google Drive izni alınamadı.'));
          return;
        }
        cachedAccessToken = resp.access_token;
        cachedTokenExpiresAt = Date.now() + 50 * 60 * 1000;
        resolve(resp.access_token);
      },
    });

    tokenClient.requestAccessToken({ prompt: '' });
  });
}

/**
 * Aktif dönem etiketinden 2 haneli kısa dönem kodu üretir: "2026-2027" -> "26_27"
 */
export function getTermShortCode(termLabel: string): string {
  const match = termLabel.trim().match(/^(\d{4})-(\d{4})$/);
  if (match) {
    return `${match[1].slice(-2)}_${match[2].slice(-2)}`;
  }
  return sanitizeFileNamePart(termLabel);
}

/**
 * Çakışma önleyici 6 karakterlik benzersiz ek üretir (örn. a9f3c1)
 */
function generateUniqueSuffix(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(3);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return Math.random().toString(16).slice(2, 8).padEnd(6, '0');
}

function sanitizeFileNamePart(name: string): string {
  const normalized = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'I')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return normalized || 'Takim';
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function findOrCreateTermSubfolder(
  accessToken: string,
  termLabel: string,
  rootFolderId?: string,
): Promise<{ id: string; name: string; created: boolean }> {
  const cleanRoot = rootFolderId ? extractDriveFolderId(rootFolderId) : '';
  const queryParts = [
    `mimeType='${FOLDER_MIME}'`,
    `name='${escapeDriveQueryValue(termLabel)}'`,
    'trashed=false',
  ];
  if (cleanRoot) {
    queryParts.push(`'${escapeDriveQueryValue(cleanRoot)}' in parents`);
  }

  const searchUrl =
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(queryParts.join(' and '))}` +
    '&fields=files(id,name)&pageSize=5&supportsAllDrives=true&includeItemsFromAllDrives=true';

  const searchRes = await fetch(searchUrl, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (searchRes.ok) {
    const searchData = (await searchRes.json()) as { files?: Array<{ id: string; name: string }> };
    if (searchData.files && searchData.files.length > 0) {
      return { id: searchData.files[0].id, name: searchData.files[0].name, created: false };
    }
  }

  // Klasör yoksa oluştur
  const metadata: Record<string, unknown> = {
    name: termLabel,
    mimeType: FOLDER_MIME,
  };
  if (cleanRoot) {
    metadata.parents = [cleanRoot];
  }

  const createRes = await fetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name&supportsAllDrives=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(metadata),
    },
  );

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Dönem alt klasörü oluşturulamadı (${termLabel}): ${createRes.status} ${errText}`);
  }

  const created = (await createRes.json()) as { id: string; name: string };
  return { id: created.id, name: created.name, created: true };
}

async function createDriveXlsxFile(
  accessToken: string,
  fileName: string,
  blob: Blob,
  folderId?: string,
): Promise<{ id: string; name: string }> {
  const metadata: Record<string, unknown> = {
    name: fileName,
    mimeType: XLSX_MIME,
  };
  if (folderId?.trim()) {
    metadata.parents = [folderId.trim()];
  }

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name&supportsAllDrives=true',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    },
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Drive dosya oluşturma hatası (${fileName}): ${res.status} ${errText}`);
  }

  return (await res.json()) as { id: string; name: string };
}

async function updateDriveXlsxFile(
  accessToken: string,
  fileId: string,
  blob: Blob,
): Promise<{ id: string; name: string }> {
  const res = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name&supportsAllDrives=true`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': XLSX_MIME,
      },
      body: blob,
    },
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Drive dosya güncelleme hatası (${fileId}): ${res.status} ${errText}`);
  }

  return (await res.json()) as { id: string; name: string };
}

export interface DriveSyncLogItem {
  label: string;
  fileName: string;
  action: 'updated' | 'created' | 'error';
  message?: string;
}

export async function syncAllToGoogleDrive(params: {
  activeTerm: AcademicTerm;
  teams: Team[];
  allMembers: Member[];
  formerMembers: FormerMember[];
  rootDriveFolderId: string;
  onProgress: (log: DriveSyncLogItem) => void;
}): Promise<DriveSyncLogItem[]> {
  const accessToken = await requestDriveAccessToken();
  const logs: DriveSyncLogItem[] = [];

  const pushLog = (item: DriveSyncLogItem) => {
    logs.push(item);
    params.onProgress(item);
  };

  const termShortCode = getTermShortCode(params.activeTerm.label);

  // 0a) Aktif dönem klasörünü çözümle veya oluştur (<root>/<YYYY-YYYY>/ — eski dönem klasörlerine dokunulmaz)
  let termFolderId = params.activeTerm.drive_folder_id?.trim() || '';
  if (!termFolderId) {
    const folder = await findOrCreateTermSubfolder(
      accessToken,
      params.activeTerm.label,
      params.rootDriveFolderId,
    );
    termFolderId = folder.id;
    await updateAcademicTermDriveIds(params.activeTerm.id, {
      drive_folder_id: termFolderId,
    });
    pushLog({
      label: `Dönem Klasörü (${params.activeTerm.label})`,
      fileName: folder.name,
      action: folder.created ? 'created' : 'updated',
    });
  }

  // 0b) Dönem klasörü içinde Takimlar/ alt klasörünü çözümle veya oluştur (<YYYY-YYYY>/Takimlar/)
  let teamsFolderId = params.activeTerm.teams_drive_folder_id?.trim() || '';
  if (!teamsFolderId) {
    const teamsFolder = await findOrCreateTermSubfolder(accessToken, 'Takimlar', termFolderId);
    teamsFolderId = teamsFolder.id;
    await updateAcademicTermDriveIds(params.activeTerm.id, {
      teams_drive_folder_id: teamsFolderId,
    });
    pushLog({
      label: `Takımlar Alt Klasörü (${params.activeTerm.label}/Takimlar)`,
      fileName: teamsFolder.name,
      action: teamsFolder.created ? 'created' : 'updated',
    });
  }

  // 1) Genel Özet Dosyası: <YYYY-YYYY>/MMK_TAKIMLAR_<KK_KK>_<benzersiz_ek>.xlsx
  const fallbackMasterName = `MMK_TAKIMLAR_${termShortCode}_${generateUniqueSuffix()}.xlsx`;
  try {
    const masterWb = buildSummaryWorkbook(params.teams, params.allMembers);
    const masterBlob = workbookToXlsxBlob(masterWb);

    if (params.activeTerm.master_excel_drive_file_id?.trim()) {
      const updated = await updateDriveXlsxFile(
        accessToken,
        params.activeTerm.master_excel_drive_file_id.trim(),
        masterBlob,
      );
      pushLog({
        label: 'Genel Özet Dosyası',
        fileName: updated.name || params.activeTerm.master_excel_drive_file_name || fallbackMasterName,
        action: 'updated',
      });
    } else {
      const created = await createDriveXlsxFile(
        accessToken,
        fallbackMasterName,
        masterBlob,
        termFolderId,
      );
      await updateAcademicTermDriveIds(params.activeTerm.id, {
        master_excel_drive_file_id: created.id,
        master_excel_drive_file_name: created.name,
      });
      pushLog({
        label: 'Genel Özet Dosyası',
        fileName: created.name,
        action: 'created',
      });
    }
  } catch (err) {
    pushLog({
      label: 'Genel Özet Dosyası',
      fileName: params.activeTerm.master_excel_drive_file_name || fallbackMasterName,
      action: 'error',
      message: err instanceof Error ? err.message : 'Bilinmeyen hata',
    });
  }

  // 2) Eski Üyeler Dosyası (Tüm Dönemler Tek Dosyada, Dönem Bazlı Sayfalarla):
  //    <YYYY-YYYY>/eski_uyeler_tumdonem_<benzersiz_ek>.xlsx
  const fallbackFormerName = `eski_uyeler_tumdonem_${generateUniqueSuffix()}.xlsx`;
  try {
    const formerWb = buildFormerMembersWorkbook(params.formerMembers, params.activeTerm.label);
    const formerBlob = workbookToXlsxBlob(formerWb);

    if (params.activeTerm.former_members_excel_drive_file_id?.trim()) {
      const updated = await updateDriveXlsxFile(
        accessToken,
        params.activeTerm.former_members_excel_drive_file_id.trim(),
        formerBlob,
      );
      pushLog({
        label: 'Eski Üyeler (Tüm Dönemler)',
        fileName:
          updated.name ||
          params.activeTerm.former_members_excel_drive_file_name ||
          fallbackFormerName,
        action: 'updated',
      });
    } else {
      const created = await createDriveXlsxFile(
        accessToken,
        fallbackFormerName,
        formerBlob,
        termFolderId,
      );
      await updateAcademicTermDriveIds(params.activeTerm.id, {
        former_members_excel_drive_file_id: created.id,
        former_members_excel_drive_file_name: created.name,
      });
      pushLog({
        label: 'Eski Üyeler (Tüm Dönemler)',
        fileName: created.name,
        action: 'created',
      });
    }
  } catch (err) {
    pushLog({
      label: 'Eski Üyeler (Tüm Dönemler)',
      fileName: params.activeTerm.former_members_excel_drive_file_name || fallbackFormerName,
      action: 'error',
      message: err instanceof Error ? err.message : 'Bilinmeyen hata',
    });
  }

  // 3) Takım Bazlı Dosyalar (<YYYY-YYYY>/Takimlar/<Takim_Adi>_<KK_KK>_<benzersiz_ek>.xlsx)
  for (const team of params.teams) {
    const teamMembers = params.allMembers.filter((m) => m.team_id === team.id);
    const wb = buildSingleTeamWorkbook(team, teamMembers);
    const blob = workbookToXlsxBlob(wb);

    try {
      if (team.drive_file_id?.trim()) {
        const updated = await updateDriveXlsxFile(accessToken, team.drive_file_id.trim(), blob);
        pushLog({
          label: team.name,
          fileName: `Takimlar/${updated.name || team.drive_file_name || `${team.name}.xlsx`}`,
          action: 'updated',
        });
      } else {
        const uniqueName = `${sanitizeFileNamePart(team.name)}_${termShortCode}_${generateUniqueSuffix()}.xlsx`;
        const created = await createDriveXlsxFile(
          accessToken,
          uniqueName,
          blob,
          teamsFolderId,
        );
        await updateTeam(team.id, {
          drive_file_id: created.id,
          drive_file_name: created.name,
        });
        pushLog({
          label: team.name,
          fileName: `Takimlar/${created.name}`,
          action: 'created',
        });
      }
    } catch (err) {
      pushLog({
        label: team.name,
        fileName: `Takimlar/${team.drive_file_name || `${team.name}.xlsx`}`,
        action: 'error',
        message: err instanceof Error ? err.message : 'Bilinmeyen hata',
      });
    }
  }

  return logs;
}
