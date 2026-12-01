import { useCallback, useEffect } from 'react';
import { useConnectionStore } from './store';
import { UserPrivilegeInfo } from './types';

export function triggerSudoAuthModal(detail: { 
  actionName?: string; 
  appName?: string; 
  onSuccess?: () => void;
  onCancel?: () => void;
}) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sshdesktop:open-sudo-auth', { detail }));
  }
}

export function useUserPrivilege(connectionIdOverride?: string) {
  const { 
    userPrivilege, 
    userPrivileges, 
    activeConnectionId, 
    fetchUserPrivilege, 
    setSudoPassword,
    connections 
  } = useConnectionStore();
  const effectiveConnId = connectionIdOverride || activeConnectionId;
  const activeServer = connections.find(c => c.id === effectiveConnId);

  // Look up privilege strictly for this server
  const serverPriv = effectiveConnId 
    ? (userPrivileges?.[effectiveConnId] || (effectiveConnId === activeConnectionId ? userPrivilege : null))
    : null;

  const fallbackUser = activeServer?.username || 'root';
  // Guard against stale cache: If serverPriv username doesn't match active server config username, invalidate it
  const isStale = Boolean(serverPriv && activeServer?.username && serverPriv.username !== activeServer.username);
  const effectivePriv = isStale ? null : serverPriv;

  // Auto-fetch privilege from remote server if not yet resolved
  useEffect(() => {
    if (effectiveConnId && !serverPriv) {
      fetchUserPrivilege(effectiveConnId).catch(() => {});
    }
  }, [effectiveConnId, serverPriv, fetchUserPrivilege]);

  const username = effectivePriv?.username || fallbackUser;
  const isRoot = effectivePriv?.is_root ?? (username === 'root');
  // If user has a password in connection profile, optimistically grant sudo until backend confirms
  const hasSudo = effectivePriv
    ? effectivePriv.has_sudo
    : (isRoot || Boolean(activeServer?.password) || activeServer?.authMethod === 'password');
  const sudoType = effectivePriv?.sudo_type || (isRoot ? 'root' : (activeServer?.password ? 'password' : 'none'));
  const isSudoAuthenticated = Boolean(isRoot || (hasSudo && (sudoType === 'passwordless' || Boolean(activeServer?.password))));
  const homeDir = effectivePriv?.home_dir || (username === 'root' ? '/root' : `/home/${username}`);
  const uid = effectivePriv?.uid ?? (username === 'root' ? 0 : 1000);
  const isLoading = !effectivePriv && Boolean(effectiveConnId);

  const refreshPrivilege = useCallback(async () => {
    if (effectiveConnId) {
      return await fetchUserPrivilege(effectiveConnId);
    }
    return null;
  }, [effectiveConnId, fetchUserPrivilege]);

  const authenticateSudo = useCallback(async (password: string, remember: boolean = false) => {
    if (effectiveConnId) {
      return await setSudoPassword(password, remember, effectiveConnId);
    }
    throw new Error('No active SSH server connection to authenticate sudo.');
  }, [effectiveConnId, setSudoPassword]);

  return {
    userPrivilege: serverPriv,
    isRoot,
    hasSudo,
    sudoType,
    isSudoAuthenticated,
    username,
    homeDir,
    uid,
    isLoading,
    refreshPrivilege,
    authenticateSudo,
    requestSudoElevation: (actionName: string, onSuccess?: () => void, appName?: string, onCancel?: () => void) => {
      triggerSudoAuthModal({ actionName, appName, onSuccess, onCancel });
    },
    executeWithSudoElevation: async <T>(
      actionName: string,
      operation: () => Promise<T>,
      appName?: string
    ): Promise<T | null> => {
      if (isRoot || isSudoAuthenticated) {
        return await operation();
      }
      return new Promise<T | null>((resolve, reject) => {
        triggerSudoAuthModal({
          actionName,
          appName: appName || 'System Privileges',
          onSuccess: async () => {
            try {
              const res = await operation();
              resolve(res);
            } catch (err) {
              reject(err);
            }
          },
          onCancel: () => {
            resolve(null);
          }
        });
      });
    }
  };
}
