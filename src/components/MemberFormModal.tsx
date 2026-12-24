import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  ListSubheader,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import { MEMBER_ROLE_GROUPS, type Member, type MemberRole } from '../types/database';
import { clearDraft, readDraft, writeDraft } from '../lib/draftStorage';
import { normalizeMemberEmails } from '../lib/emailUtils';

export interface MemberFormValues {
  full_name: string;
  role: MemberRole;
  phone: string;
  email: string;
  secondary_email: string;
  student_no: string;
  department: string;
  isg_status?: boolean;
  isg_form_link?: string;
  /** Yalnızca Süper Admin formunda (canEditTcNo=true) doldurulur */
  tc_no?: string;
}

interface MemberFormDraft {
  fullName: string;
  role: MemberRole;
  phone: string;
  email: string;
  secondaryEmail: string;
  showSecondaryEmail: boolean;
  studentNo: string;
  department: string;
  isgStatus: boolean;
  isgFormLink: string;
}

interface MemberFormModalProps {
  title: string;
  initial?: Partial<Member>;
  canEditIsg: boolean;
  canEditTcNo?: boolean;
  existingCaptainCountExcludingSelf: number;
  draftKey?: string;
  onClose: () => void;
  onSave: (values: MemberFormValues) => Promise<void> | void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TC_NO_RE = /^[0-9]{11}$/;

export function MemberFormModal({
  title,
  initial,
  canEditIsg,
  canEditTcNo = false,
  existingCaptainCountExcludingSelf,
  draftKey,
  onClose,
  onSave,
}: MemberFormModalProps) {
  const savedDraft = readDraft<MemberFormDraft>(draftKey);
  const [fullName, setFullName] = useState(savedDraft?.fullName ?? initial?.full_name ?? '');
  const [role, setRole] = useState<MemberRole>(savedDraft?.role ?? initial?.role ?? 'Üye');
  const [phone, setPhone] = useState(savedDraft?.phone ?? initial?.phone ?? '');
  const [email, setEmail] = useState(savedDraft?.email ?? initial?.email ?? '');
  const initialSecondary = savedDraft?.secondaryEmail ?? initial?.secondary_email ?? '';
  const [secondaryEmail, setSecondaryEmail] = useState(initialSecondary);
  const [showSecondaryEmail, setShowSecondaryEmail] = useState(
    savedDraft?.showSecondaryEmail ?? Boolean(initialSecondary.trim()),
  );
  const [studentNo, setStudentNo] = useState(savedDraft?.studentNo ?? initial?.student_no ?? '');
  const [department, setDepartment] = useState(savedDraft?.department ?? initial?.department ?? '');
  // Güvenlik: T.C. Kimlik No hiçbir zaman sessionStorage taslağına yazılmaz
  const [tcNo, setTcNo] = useState(canEditTcNo ? (initial?.tc_no ?? '') : '');
  const [isgStatus, setIsgStatus] = useState(savedDraft?.isgStatus ?? Boolean(initial?.isg_status));
  const [isgFormLink, setIsgFormLink] = useState(savedDraft?.isgFormLink ?? initial?.isg_form_link ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!draftKey) return;
    writeDraft<MemberFormDraft>(draftKey, {
      fullName,
      role,
      phone,
      email,
      secondaryEmail,
      showSecondaryEmail,
      studentNo,
      department,
      isgStatus,
      isgFormLink,
    });
  }, [
    draftKey,
    fullName,
    role,
    phone,
    email,
    secondaryEmail,
    showSecondaryEmail,
    studentNo,
    department,
    isgStatus,
    isgFormLink,
  ]);

  const handleCancel = () => {
    clearDraft(draftKey);
    onClose();
  };

  const isCaptainSelected = role === 'Takım Kaptanı';
  const captainLimitReached = isCaptainSelected && existingCaptainCountExcludingSelf >= 2;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!fullName.trim()) {
      setError('Ad-Soyad alanı zorunludur.');
      return;
    }

    const rawPrimary = email.trim().toLowerCase();
    const rawSecondary = showSecondaryEmail ? secondaryEmail.trim().toLowerCase() : '';

    if (rawPrimary && !EMAIL_RE.test(rawPrimary)) {
      setError('Geçerli bir ana e-posta adresi giriniz.');
      return;
    }

    if (rawSecondary && !EMAIL_RE.test(rawSecondary)) {
      setError('Geçerli bir ek e-posta adresi giriniz.');
      return;
    }

    if (rawPrimary && rawSecondary && rawPrimary === rawSecondary) {
      setError('Ana e-posta ve ek e-posta aynı olamaz.');
      return;
    }

    const normalized = normalizeMemberEmails(rawPrimary, rawSecondary);

    if (isCaptainSelected) {
      if (existingCaptainCountExcludingSelf >= 2) {
        setError('Bir takımda en fazla 2 adet Takım Kaptanı bulunabilir.');
        return;
      }
      if (!normalized.email || !EMAIL_RE.test(normalized.email)) {
        setError('Takım Kaptanı rolü için geçerli bir e-posta (Gmail) adresi girilmesi zorunludur.');
        return;
      }
    }

    if (canEditTcNo && tcNo.trim() && !TC_NO_RE.test(tcNo.trim())) {
      setError('T.C. Kimlik No 11 haneli rakamlardan oluşmalıdır (veya boş bırakılabilir).');
      return;
    }

    try {
      setSaving(true);
      const payload: MemberFormValues = {
        full_name: fullName.trim(),
        role,
        phone: phone.trim(),
        email: normalized.email ?? '',
        secondary_email: normalized.secondary_email ?? '',
        student_no: studentNo.trim(),
        department: department.trim(),
      };
      if (canEditIsg) {
        payload.isg_status = isgStatus;
        payload.isg_form_link = isgFormLink.trim();
      }
      if (canEditTcNo) {
        payload.tc_no = tcNo.trim();
      }
      await onSave(payload);
      clearDraft(draftKey);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kayıt sırasında hata oluştu.');
    } finally {
      setSaving(false);
    }
  };

  // Build flat MenuItem / ListSubheader array for MUI Select
  const roleMenuItems: React.ReactNode[] = [];
  for (const group of MEMBER_ROLE_GROUPS) {
    roleMenuItems.push(
      <ListSubheader
        key={`hdr-${group.label}`}
        sx={{ fontSize: '0.72rem', fontWeight: 700, lineHeight: '30px', bgcolor: 'background.paper' }}
      >
        {group.label}
      </ListSubheader>,
    );
    for (const r of group.roles) {
      const disabled = r === 'Takım Kaptanı' && existingCaptainCountExcludingSelf >= 2;
      roleMenuItems.push(
        <MenuItem key={r} value={r} disabled={disabled} sx={{ fontSize: '0.85rem' }}>
          {r}
          {disabled ? ' (Maks. 2 Kaptan Dolu)' : ''}
        </MenuItem>,
      );
    }
  }

  return (
    <Dialog open onClose={handleCancel} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span>{title}</span>
        <IconButton size="small" onClick={handleCancel} aria-label="Kapat">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <Box component="form" onSubmit={handleSubmit}>
        <DialogContent sx={{ pt: 2.5 }}>
          <Stack spacing={2}>
            {error && <Alert severity="error">{error}</Alert>}

            <TextField
              label="Ad-Soyad"
              required
              fullWidth
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />

            <Box>
              <FormControl fullWidth size="small" required>
                <InputLabel id="member-role-select-label">Görev</InputLabel>
                <Select
                  labelId="member-role-select-label"
                  label="Görev"
                  value={role}
                  onChange={(e) => setRole(e.target.value as MemberRole)}
                >
                  {roleMenuItems}
                </Select>
              </FormControl>

              {isCaptainSelected && (
                <Alert severity="warning" variant="outlined" sx={{ mt: 1.25, py: 0.5 }}>
                  <Typography variant="caption">
                    Önerilen: Sadece zorunlu durumlarda Takım Kaptanı atayınız (düzenleme yetkisi verir); diğer
                    durumlarda Üye veya Birim Başkanı seçiniz.
                  </Typography>
                </Alert>
              )}
            </Box>

            <Stack spacing={1.25}>
              <TextField
                label={isCaptainSelected ? 'Ana E-posta (Gmail)' : 'Ana E-posta (Gmail — Opsiyonel)'}
                type="email"
                fullWidth
                required={isCaptainSelected && !secondaryEmail.trim()}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ornek@gmail.com"
              />

              {!showSecondaryEmail ? (
                <Box>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<AddIcon fontSize="small" />}
                    onClick={() => setShowSecondaryEmail(true)}
                    sx={{ borderStyle: 'dashed', fontSize: '0.75rem' }}
                  >
                    Ek Mail Ekle
                  </Button>
                </Box>
              ) : (
                <Paper sx={{ p: 1.5, bgcolor: 'background.default' }}>
                  <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                    <Typography variant="caption" sx={{ fontWeight: 600 }}>
                      Ek E-posta{' '}
                      <Box component="span" sx={{ fontWeight: 400, color: 'text.secondary' }}>
                        (İsteğe bağlı — maks. 2 e-posta)
                      </Box>
                    </Typography>
                    <Tooltip title="Ek e-postayı kaldır">
                      <IconButton
                        size="small"
                        onClick={() => {
                          setSecondaryEmail('');
                          setShowSecondaryEmail(false);
                        }}
                        aria-label="Ek e-postayı kaldır"
                      >
                        <CloseIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </Stack>
                  <TextField
                    type="email"
                    fullWidth
                    value={secondaryEmail}
                    onChange={(e) => setSecondaryEmail(e.target.value)}
                    placeholder="ikinci.hesap@gmail.com"
                    helperText="Kullanıcı her iki Google hesabıyla da aynı üye profili olarak giriş yapabilir."
                  />
                </Paper>
              )}
            </Stack>

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label="Telefon"
                fullWidth
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="05XX XXX XX XX"
                slotProps={{ htmlInput: { style: { fontVariantNumeric: 'tabular-nums' } } }}
              />
              <TextField
                label="Öğrenci No"
                fullWidth
                value={studentNo}
                onChange={(e) => setStudentNo(e.target.value)}
                slotProps={{ htmlInput: { style: { fontVariantNumeric: 'tabular-nums' } } }}
              />
            </Stack>

            <TextField
              label="Bölüm"
              fullWidth
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="Mekatronik Mühendisliği"
            />

            {canEditTcNo && (
              <>
                <Divider />
                <TextField
                  label="T.C. Kimlik No (Opsiyonel — Yalnızca Kurucu & Tam Yetkili)"
                  fullWidth
                  value={tcNo}
                  onChange={(e) => setTcNo(e.target.value.replace(/\D/g, '').slice(0, 11))}
                  placeholder="11 haneli T.C. Kimlik No (isteğe bağlı)"
                  helperText="Gizli tutulur; kaptanlar ve üyeler göremez, PDF çıktılarında yer almaz."
                  slotProps={{
                    htmlInput: {
                      inputMode: 'numeric',
                      maxLength: 11,
                      style: { fontFamily: 'monospace', fontVariantNumeric: 'tabular-nums' },
                    },
                  }}
                />
              </>
            )}

            {canEditIsg && (
              <>
                <Divider />
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={isgStatus}
                      onChange={(e) => setIsgStatus(e.target.checked)}
                    />
                  }
                  label={<Typography variant="body2">İSG Durumu Tamamlandı</Typography>}
                />
                <TextField
                  label="İSG Form Linki"
                  type="url"
                  fullWidth
                  value={isgFormLink}
                  onChange={(e) => setIsgFormLink(e.target.value)}
                  placeholder="https://drive.google.com/..."
                />
              </>
            )}
          </Stack>
        </DialogContent>

        <DialogActions>
          <Button variant="outlined" color="inherit" onClick={handleCancel}>
            İptal
          </Button>
          <Button type="submit" variant="contained" disabled={saving || captainLimitReached}>
            {saving ? 'Kaydediliyor...' : 'Kaydet'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
