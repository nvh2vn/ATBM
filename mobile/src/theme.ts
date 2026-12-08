export const colors = {
  primary: '#6D28D9',
  primaryDark: '#4C1D95',
  accent: '#DB2777',
  bg: '#F5F3FF',
  card: '#FFFFFF',
  text: '#1F1B2E',
  muted: '#6B6785',
  border: '#E3DFF2',
  success: '#059669',
  warning: '#D97706',
  danger: '#DC2626',
  info: '#2563EB',
};

export const statusColor: Record<string, string> = {
  available: colors.success,
  occupied: colors.accent,
  cleaning: colors.warning,
  maintenance: colors.muted,
  pending: colors.warning,
  confirmed: colors.info,
  checked_in: colors.accent,
  completed: colors.success,
  cancelled: colors.muted,
};
