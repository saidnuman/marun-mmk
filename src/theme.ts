import { createTheme, type PaletteMode } from '@mui/material/styles';
import { trTR } from '@mui/material/locale';

export function createAppTheme(mode: PaletteMode) {
  const isLight = mode === 'light';

  return createTheme(
    {
      palette: {
        mode,
        primary: {
          main: isLight ? '#0F4C81' : '#60A5FA',
          light: isLight ? '#2B6CA3' : '#93C5FD',
          dark: isLight ? '#0A355C' : '#3B82F6',
          contrastText: isLight ? '#FFFFFF' : '#0D1117',
        },
        secondary: {
          main: isLight ? '#475569' : '#94A3B8',
        },
        success: {
          main: isLight ? '#1E7E34' : '#4ADE80',
          dark: isLight ? '#155D27' : '#22C55E',
        },
        warning: {
          main: isLight ? '#B45309' : '#FBBF24',
          dark: isLight ? '#92400E' : '#F59E0B',
        },
        error: {
          main: isLight ? '#C62828' : '#F87171',
          dark: isLight ? '#9B1C1C' : '#EF4444',
        },
        info: {
          main: isLight ? '#0F4C81' : '#60A5FA',
        },
        background: {
          default: isLight ? '#F6F8FA' : '#121417',
          paper: isLight ? '#FFFFFF' : '#1A1D21',
        },
        divider: isLight ? '#E0E4E8' : '#2C313A',
        text: {
          primary: isLight ? '#171C24' : '#E6E8EC',
          secondary: isLight ? '#57606A' : '#9BA3AE',
        },
      },
      shape: {
        borderRadius: 6,
      },
      typography: {
        fontFamily: 'Inter, Roboto, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        h5: {
          fontWeight: 700,
          letterSpacing: '-0.01em',
        },
        h6: {
          fontWeight: 700,
          letterSpacing: '-0.01em',
        },
        subtitle1: {
          fontWeight: 600,
        },
        subtitle2: {
          fontWeight: 600,
        },
        button: {
          textTransform: 'none',
          fontWeight: 600,
        },
      },
      components: {
        MuiCssBaseline: {
          styleOverrides: {
            body: {
              WebkitFontSmoothing: 'antialiased',
              MozOsxFontSmoothing: 'grayscale',
            },
          },
        },
        MuiPaper: {
          defaultProps: {
            variant: 'outlined',
            elevation: 0,
          },
          styleOverrides: {
            root: {
              backgroundImage: 'none',
            },
          },
        },
        MuiCard: {
          defaultProps: {
            variant: 'outlined',
            elevation: 0,
          },
        },
        MuiAppBar: {
          defaultProps: {
            elevation: 0,
            color: 'inherit',
          },
          styleOverrides: {
            root: {
              backgroundImage: 'none',
            },
          },
        },
        MuiButton: {
          defaultProps: {
            disableElevation: true,
          },
          styleOverrides: {
            root: {
              textTransform: 'none',
              fontWeight: 600,
            },
          },
        },
        MuiTab: {
          styleOverrides: {
            root: {
              textTransform: 'none',
              fontWeight: 600,
              minHeight: 44,
            },
          },
        },
        MuiTable: {
          defaultProps: {
            size: 'small',
          },
        },
        MuiTableHead: {
          styleOverrides: {
            root: ({ theme }) => ({
              backgroundColor:
                theme.palette.mode === 'light' ? '#F3F5F7' : '#20242A',
              '& .MuiTableCell-head': {
                fontWeight: 600,
                fontSize: '0.72rem',
                letterSpacing: '0.03em',
                textTransform: 'uppercase',
                color: theme.palette.text.secondary,
                whiteSpace: 'nowrap',
                borderBottomColor: theme.palette.divider,
              },
            }),
          },
        },
        MuiTableCell: {
          styleOverrides: {
            root: ({ theme }) => ({
              borderBottomColor: theme.palette.divider,
              paddingTop: 8,
              paddingBottom: 8,
            }),
          },
        },
        MuiChip: {
          defaultProps: {
            size: 'small',
          },
          styleOverrides: {
            root: {
              fontWeight: 500,
            },
          },
        },
        MuiDialog: {
          defaultProps: {
            slotProps: {
              paper: {
                variant: 'outlined',
                elevation: 0,
              },
            },
          },
        },
        MuiDialogTitle: {
          styleOverrides: {
            root: ({ theme }) => ({
              fontSize: '1rem',
              fontWeight: 700,
              borderBottom: `1px solid ${theme.palette.divider}`,
              paddingTop: 14,
              paddingBottom: 14,
            }),
          },
        },
        MuiDialogActions: {
          styleOverrides: {
            root: ({ theme }) => ({
              borderTop: `1px solid ${theme.palette.divider}`,
              padding: '12px 20px',
            }),
          },
        },
        MuiTextField: {
          defaultProps: {
            size: 'small',
            variant: 'outlined',
          },
        },
        MuiSelect: {
          defaultProps: {
            size: 'small',
          },
        },
        MuiAlert: {
          styleOverrides: {
            root: {
              borderRadius: 6,
            },
          },
        },
      },
    },
    trTR,
  );
}
