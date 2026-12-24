import React from 'react';
import {
  Alert,
  AlertTitle,
  Box,
  Button,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import SendIcon from '@mui/icons-material/Send';
import { submitErrorFeedbackReport } from '../lib/api';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorStack: string;
  reporting: boolean;
  reported: boolean;
  reportError: string | null;
  extraNote: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      errorStack: '',
      reporting: false,
      reported: false,
      reportError: null,
      extraNote: '',
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'Beklenmeyen bir uygulama hatası oluştu.',
      errorStack: (error?.stack || '').slice(0, 1000),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    const compStack = (info?.componentStack || '').slice(0, 500);
    if (compStack) {
      this.setState((prev) => ({
        errorStack: `${prev.errorStack}\n${compStack}`.trim().slice(0, 1400),
      }));
    }
    console.error('MMK ErrorBoundary caught error:', error, info);
  }

  handleReport = async () => {
    if (this.state.reporting || this.state.reported) return;
    try {
      this.setState({ reporting: true, reportError: null });
      const details = [
        `[UYGULAMA ÇÖKMESİ — ErrorBoundary]`,
        `Tarih: ${new Date().toLocaleString('tr-TR')}`,
        `Hata: ${this.state.errorMessage}`,
        this.state.errorStack ? `Detay:\n${this.state.errorStack}` : '',
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, 1500);

      await submitErrorFeedbackReport({
        reportType: 'system_error',
        contextPage: 'Uygulama Çökmesi (ErrorBoundary)',
        errorDetails: details,
        userNote: this.state.extraNote.trim() || null,
      });
      this.setState({ reported: true });
    } catch (err) {
      this.setState({
        reportError:
          err instanceof Error
            ? err.message
            : 'Hata Kurucu Admine iletilemedi (Kurucu hesabıysanız veya oturum kapalıysa gönderilemez).',
      });
    } finally {
      this.setState({ reporting: false });
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <Box
        sx={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: 'background.default',
          p: 2.5,
        }}
      >
        <Paper sx={{ width: '100%', maxWidth: 540, p: 3 }}>
          <Stack spacing={2.5}>
            <Alert severity="error" variant="outlined">
              <AlertTitle sx={{ fontWeight: 700 }}>Beklenmeyen Bir Hata Oluştu</AlertTitle>
              <Typography variant="body2" sx={{ mb: 1.5 }}>
                Uygulama ekranı yüklenirken beklenmeyen bir sorunla karşılaşıldı. Sayfayı yenileyebilir veya
                hatayı doğrudan Kurucu Admine iletebilirsiniz.
              </Typography>
              <Box
                component="pre"
                sx={{
                  m: 0,
                  p: 1.5,
                  maxHeight: 140,
                  overflowY: 'auto',
                  whiteSpace: 'pre-wrap',
                  fontFamily: 'monospace',
                  fontSize: '0.75rem',
                  borderRadius: 1,
                  border: 1,
                  borderColor: 'divider',
                  bgcolor: 'background.default',
                }}
              >
                {this.state.errorMessage}
              </Box>
              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', mt: 1.5 }} useFlexGap>
                <Button
                  size="small"
                  variant="contained"
                  color="warning"
                  disabled={this.state.reporting || this.state.reported}
                  startIcon={
                    this.state.reported ? (
                      <CheckCircleOutlineIcon fontSize="small" />
                    ) : (
                      <SendIcon fontSize="small" />
                    )
                  }
                  onClick={() => void this.handleReport()}
                >
                  {this.state.reported
                    ? 'Kurucu Admine İletildi ✓'
                    : this.state.reporting
                      ? 'İletiliyor...'
                      : 'Hatayı Kurucu Admine İlet'}
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<RefreshIcon fontSize="small" />}
                  onClick={() => window.location.reload()}
                >
                  Sayfayı Yenile
                </Button>
              </Stack>
            </Alert>

            {!this.state.reported && (
              <TextField
                multiline
                rows={2}
                fullWidth
                slotProps={{ htmlInput: { maxLength: 500 } }}
                value={this.state.extraNote}
                onChange={(e) => this.setState({ extraNote: e.target.value })}
                label="İsteğe bağlı ek not"
                placeholder="Hatadan hemen önce ne yapıyordunuz?"
              />
            )}

            {this.state.reportError && (
              <Alert severity="warning">{this.state.reportError}</Alert>
            )}
          </Stack>
        </Paper>
      </Box>
    );
  }
}
