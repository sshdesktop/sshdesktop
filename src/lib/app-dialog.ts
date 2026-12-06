import { create } from 'zustand';

export type AppDialogKind = 'alert' | 'confirm' | 'prompt';
export type AppDialogVariant = 'info' | 'success' | 'warning' | 'error' | 'danger';

export interface AppDialogOptions {
  title?: string;
  variant?: AppDialogVariant;
  confirmText?: string;
  cancelText?: string;
  placeholder?: string;
}

export interface AppDialogRequest {
  id: string;
  kind: AppDialogKind;
  title: string;
  message: string;
  variant: AppDialogVariant;
  confirmText: string;
  cancelText: string;
  defaultValue: string;
  placeholder: string;
  resolve: (value: any) => void;
}

interface AppDialogState {
  current: AppDialogRequest | null;
  queue: AppDialogRequest[];
  enqueue: (req: AppDialogRequest) => void;
  closeCurrent: (value: any) => void;
}

export const useAppDialogStore = create<AppDialogState>((set, get) => ({
  current: null,
  queue: [],
  enqueue: (req) => {
    const { current, queue } = get();
    if (!current) {
      set({ current: req });
    } else {
      set({ queue: [...queue, req] });
    }
  },
  closeCurrent: (value) => {
    const { current, queue } = get();
    if (!current) return;
    const resolver = current.resolve;
    const [next, ...rest] = queue;
    set({ current: next || null, queue: rest });
    resolver(value);
  },
}));

function inferAlertDefaults(message: string, variant?: AppDialogVariant): { title: string; variant: AppDialogVariant } {
  if (variant) {
    const defaultTitle =
      variant === 'error' || variant === 'danger'
        ? 'Error'
        : variant === 'warning'
        ? 'Warning'
        : variant === 'success'
        ? 'Success'
        : 'Notice';
    return { title: defaultTitle, variant };
  }
  const lower = message.toLowerCase();
  if (lower.includes('error') || lower.includes('failed') || lower.includes('cannot ')) {
    return { title: 'Error', variant: 'error' };
  }
  if (lower.includes('unavailable') || lower.includes('warning') || lower.includes('did not return')) {
    return { title: 'Warning', variant: 'warning' };
  }
  if (lower.includes('success')) {
    return { title: 'Success', variant: 'success' };
  }
  return { title: 'SSH Desktop Alert', variant: 'info' };
}

export function appAlert(message: string, options: AppDialogOptions = {}): Promise<void> {
  const inferred = inferAlertDefaults(message, options.variant);
  return new Promise<void>((resolve) => {
    useAppDialogStore.getState().enqueue({
      id: `dlg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind: 'alert',
      title: options.title || inferred.title,
      message,
      variant: inferred.variant,
      confirmText: options.confirmText || 'OK',
      cancelText: '',
      defaultValue: '',
      placeholder: '',
      resolve: () => resolve(),
    });
  });
}

export function appConfirm(message: string, options: AppDialogOptions = {}): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    useAppDialogStore.getState().enqueue({
      id: `dlg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind: 'confirm',
      title: options.title || 'Confirm Action',
      message,
      variant: options.variant || 'warning',
      confirmText: options.confirmText || 'Confirm',
      cancelText: options.cancelText || 'Cancel',
      defaultValue: '',
      placeholder: '',
      resolve: (val: unknown) => resolve(Boolean(val)),
    });
  });
}

export function appPrompt(
  message: string,
  defaultValue = '',
  options: AppDialogOptions = {}
): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    useAppDialogStore.getState().enqueue({
      id: `dlg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind: 'prompt',
      title: options.title || 'Input Required',
      message,
      variant: options.variant || 'info',
      confirmText: options.confirmText || 'OK',
      cancelText: options.cancelText || 'Cancel',
      defaultValue,
      placeholder: options.placeholder || '',
      resolve: (val: unknown) => resolve(typeof val === 'string' ? val : null),
    });
  });
}
