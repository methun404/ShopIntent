let enabled = localStorage.getItem('si:haptics') !== '0';
export const setHaptics = (on: boolean) => {
  enabled = on;
  localStorage.setItem('si:haptics', on ? '1' : '0');
};
export const hapticsOn = () => enabled;
/** Light tactile tick on supporting devices (Android); silently ignored elsewhere. */
export function haptic(kind: 'tap' | 'success' | 'warn' = 'tap') {
  if (!enabled || !('vibrate' in navigator)) return;
  try {
    navigator.vibrate(kind === 'tap' ? 8 : kind === 'success' ? [10, 40, 18] : [30, 40, 30]);
  } catch {
    /* ignore */
  }
}
