import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  Link,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Stack,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import FeedbackOutlinedIcon from '@mui/icons-material/FeedbackOutlined';
import GroupOutlinedIcon from '@mui/icons-material/GroupOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import MailOutlineIcon from '@mui/icons-material/EmailOutlined';
import VerifiedUserOutlinedIcon from '@mui/icons-material/VerifiedUserOutlined';
import WorkspacePremiumOutlinedIcon from '@mui/icons-material/WorkspacePremiumOutlined';
import { fetchSuperAdminContacts } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import type { SuperAdminContact } from '../types/database';
import { ReportErrorToFounderModal } from './ReportErrorToFounderModal';

export function AdminContactFooter() {
  const { profile } = useAuth();
  const [contacts, setContacts] = useState<SuperAdminContact[]>([]);
  const [adminsOpen, setAdminsOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  const canSendFeedback =
    Boolean(profile) &&
    profile?.role !== 'unauthorized' &&
    !profile?.is_founder &&
    (profile?.email ?? '').toLowerCase() !== 'saidnumancaliskan1@gmail.com';

  useEffect(() => {
    let active = true;
    fetchSuperAdminContacts()
      .then((list) => {
        if (active) setContacts(list);
      })
      .catch(() => {
        // silent footer fallback
      });
    return () => {
      active = false;
    };
  }, []);

  const founderContact =
    contacts.find((c) => c.is_founder || c.email.toLowerCase() === 'saidnumancaliskan1@gmail.com') ??
    contacts[0] ??
    null;

  return (
    <>
      <Box component="footer" sx={{ mt: 6, bgcolor: 'background.paper' }}>
        <Divider />
        <Box
          sx={{
            maxWidth: 1280,
            mx: 'auto',
            px: { xs: 2, sm: 3 },
            py: 1.75,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1.5,
          }}
        >
          {founderContact && (
            <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <MailOutlineIcon sx={{ fontSize: 15, color: 'text.secondary' }} />
              <Typography variant="caption" color="text.secondary">
                <strong>Kurucu Süper Admin:</strong> {founderContact.full_name}{' '}
                <Link href={`mailto:${founderContact.email}`} underline="hover">
                  ({founderContact.email})
                </Link>
              </Typography>

              <Button
                size="small"
                variant="text"
                startIcon={<GroupOutlinedIcon sx={{ fontSize: 15 }} />}
                onClick={() => setAdminsOpen(true)}
                sx={{ fontSize: '0.74rem', py: 0.25, px: 1, minHeight: 0 }}
              >
                Tüm Adminler
              </Button>

              {canSendFeedback && (
                <Button
                  size="small"
                  variant="text"
                  color="warning"
                  startIcon={<FeedbackOutlinedIcon sx={{ fontSize: 15 }} />}
                  onClick={() => setFeedbackOpen(true)}
                  sx={{ fontSize: '0.74rem', py: 0.25, px: 1, minHeight: 0 }}
                >
                  Sorun / Geri Bildirim Bildir
                </Button>
              )}
            </Stack>
          )}

          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', ml: 'auto' }}>
            <VerifiedUserOutlinedIcon sx={{ fontSize: 15, color: 'success.main' }} />
            <Typography variant="caption" color="text.secondary">
              Gizlilik.
            </Typography>
            <Button
              size="small"
              variant="text"
              onClick={() => setPrivacyOpen(true)}
              sx={{ fontSize: '0.74rem', py: 0.25, px: 0.75, minHeight: 0 }}
            >
              Veri Gizliliği
            </Button>
          </Stack>
        </Box>
      </Box>

      {/* Süper Admin İletişim Listesi Modalı */}
      <Dialog open={adminsOpen} onClose={() => setAdminsOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <GroupOutlinedIcon color="primary" fontSize="small" />
            <span>Süper Admin İletişim Listesi</span>
          </Stack>
          <IconButton size="small" onClick={() => setAdminsOpen(false)} aria-label="Kapat">
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent sx={{ pt: 2 }}>
          <List disablePadding sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
            {contacts.map((c, idx) => {
              const isFounder =
                c.is_founder || c.email.toLowerCase() === 'saidnumancaliskan1@gmail.com';
              return (
                <ListItem key={c.email} divider={idx < contacts.length - 1} sx={{ py: 1.25 }}>
                  <ListItemText
                    primary={
                      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                        {isFounder && <WorkspacePremiumOutlinedIcon sx={{ fontSize: 16, color: 'warning.main' }} />}
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          {c.full_name}
                        </Typography>
                        {isFounder && (
                          <Chip label="Kurucu" size="small" color="warning" variant="outlined" sx={{ height: 20 }} />
                        )}
                      </Stack>
                    }
                    secondary={
                      <Link
                        href={`mailto:${c.email}`}
                        underline="hover"
                        variant="caption"
                        sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, mt: 0.25 }}
                      >
                        <MailOutlineIcon sx={{ fontSize: 13 }} />
                        {c.email}
                      </Link>
                    }
                  />
                </ListItem>
              );
            })}
          </List>
        </DialogContent>
        <DialogActions>
          <Button variant="contained" size="small" onClick={() => setAdminsOpen(false)}>
            Kapat
          </Button>
        </DialogActions>
      </Dialog>

      {/* Veri Gizliliği Modalı */}
      <Dialog open={privacyOpen} onClose={() => setPrivacyOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <VerifiedUserOutlinedIcon color="success" fontSize="small" />
            <span>Veri Gizliliği ve Güvenliği</span>
          </Stack>
          <IconButton size="small" onClick={() => setPrivacyOpen(false)} aria-label="Kapat">
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent sx={{ pt: 2 }}>
          <List dense disablePadding>
            {[
              {
                title: 'Google Kimlik Doğrulaması:',
                text: 'Sisteme girişler yalnızca Google OAuth doğrulamasıyla yapılır; sistemde hiçbir kullanıcı şifresi saklanmaz.',
              },
              {
                title: 'Satır Bazlı Güvenlik (RLS):',
                text: 'Tüm veriler veritabanı seviyesinde yetki kurallarıyla korunur; her kullanıcı yalnızca yetkili olduğu takım ve alanlara erişebilir.',
              },
              {
                title: 'Hassas Bilgi Koruması:',
                text: 'Hassas kişisel verileriniz satır bazlı veritabanı güvenliği ile korunur; yetkisiz kişilerce kesinlikle görüntülenemez ve yalnızca kulüp içi yönetim amacıyla kullanılır.',
              },
              {
                title: 'Kulüp İçi Kullanım:',
                text: 'Kayıtlı bilgiler yalnızca Marmara Üniversitesi Mekatronik Mühendisliği Kulübü takım koordinasyonu amacıyla kullanılır ve üçüncü taraflarla paylaşılmaz.',
              },
            ].map((item) => (
              <ListItem key={item.title} alignItems="flex-start" sx={{ px: 0 }}>
                <ListItemIcon sx={{ minWidth: 28, mt: 0.5 }}>
                  <LockOutlinedIcon fontSize="small" color="primary" />
                </ListItemIcon>
                <ListItemText
                  primary={
                    <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.6 }}>
                      <Box component="strong" sx={{ color: 'text.primary' }}>
                        {item.title}
                      </Box>{' '}
                      {item.text}
                    </Typography>
                  }
                />
              </ListItem>
            ))}
          </List>
        </DialogContent>
        <DialogActions>
          <Button variant="contained" size="small" onClick={() => setPrivacyOpen(false)}>
            Anladım
          </Button>
        </DialogActions>
      </Dialog>

      {feedbackOpen && (
        <ReportErrorToFounderModal
          mode="user_feedback"
          onClose={() => setFeedbackOpen(false)}
        />
      )}
    </>
  );
}
