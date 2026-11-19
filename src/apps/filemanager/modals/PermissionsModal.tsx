import React, { useState, useEffect } from 'react';
import { Key, Users, X, RefreshCw, AlertTriangle, ShieldCheck } from 'lucide-react';
import { RemoteFile } from '../types';
import { sftpChmod, sftpChown, userList, groupList } from '../../../lib/tauri-bridge';

interface ChmodModalProps {
  isOpen: boolean;
  target: RemoteFile | null;
  currentPath: string;
  activeConnId: string;
  onClose: () => void;
  onSuccess: () => void;
}

export const ChmodModal: React.FC<ChmodModalProps> = ({
  isOpen,
  target,
  currentPath,
  activeConnId,
  onClose,
  onSuccess,
}) => {
  const [octalMode, setOctalMode] = useState('755');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen || !target) return null;

  const targetPath = target.fullPath || (currentPath === '/' ? `/${target.name}` : `${currentPath}/${target.name}`);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const modeNum = parseInt(octalMode, 8);
    if (isNaN(modeNum)) {
      setError('Invalid octal mode (e.g. 755, 644)');
      return;
    }
    setIsSubmitting(true);
    setError(null);
    try {
      await sftpChmod(activeConnId, targetPath, modeNum);
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(String(err?.message || err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-6 animate-in fade-in duration-150">
      <form onSubmit={handleSubmit} className="bg-[#1e1e2e] border border-white/10 rounded-3xl w-full max-w-sm p-6 space-y-4 shadow-2xl">
        <h3 className="font-bold text-base text-white flex items-center space-x-2">
          <Key className="w-5 h-5 text-amber-400" />
          <span>Modify Permissions (chmod)</span>
        </h3>
        <p className="text-xs text-gray-400 font-mono truncate">{target.name}</p>

        {error && (
          <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-3 flex items-start space-x-2 text-rose-300 text-xs">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="bg-[#11111b] p-3 rounded-2xl border border-white/10 space-y-2">
          <label className="text-[11px] text-gray-400 block font-medium">Octal Mode (e.g. 755, 644, 777)</label>
          <input
            type="text"
            autoFocus
            required
            disabled={isSubmitting}
            maxLength={4}
            value={octalMode}
            onChange={e => setOctalMode(e.target.value)}
            className="w-full bg-[#1e1e2e] border border-white/20 rounded-xl px-3 py-1.5 text-base font-mono text-center text-white focus:outline-none focus:border-blue-500 disabled:opacity-50"
          />
        </div>

        <div className="flex justify-end space-x-2 pt-2">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs text-gray-400 hover:text-white"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="px-4 py-2 rounded-xl text-xs bg-blue-600 hover:bg-blue-500 text-white font-medium shadow-md flex items-center space-x-1.5 disabled:opacity-50"
          >
            {isSubmitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
            <span>Apply chmod</span>
          </button>
        </div>
      </form>
    </div>
  );
};

interface ChownModalProps {
  isOpen: boolean;
  target: RemoteFile | null;
  selectedFiles: string[];
  currentPath: string;
  activeConnId: string;
  onClose: () => void;
  onSuccess: () => void;
}

export const ChownModal: React.FC<ChownModalProps> = ({
  isOpen,
  target,
  selectedFiles,
  currentPath,
  activeConnId,
  onClose,
  onSuccess,
}) => {
  const [owner, setOwner] = useState('');
  const [group, setGroup] = useState('');
  const [availableUsers, setAvailableUsers] = useState<string[]>([]);
  const [availableGroups, setAvailableGroups] = useState<string[]>([]);
  const [isLoadingAccounts, setIsLoadingAccounts] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Pre-populate existing user & group from target file info, and load system users/groups from server
  useEffect(() => {
    if (!isOpen) return;
    setError(null);

    // 1. Pre-populate from target owner string if present (e.g. "root:root" or "ubuntu")
    if (target?.owner) {
      const parts = target.owner.trim().split(/[:\s]+/);
      setOwner(parts[0] || '');
      setGroup(parts[1] || parts[0] || '');
    } else {
      setOwner('');
      setGroup('');
    }

    // 2. Fetch server user list and group list
    if (activeConnId) {
      setIsLoadingAccounts(true);
      Promise.allSettled([
        userList(activeConnId),
        groupList(activeConnId),
      ]).then(([usersRes, groupsRes]) => {
        if (usersRes.status === 'fulfilled' && Array.isArray(usersRes.value)) {
          const uNames = usersRes.value
            .map((u: any) => (typeof u === 'string' ? u : u.username || u.name || ''))
            .filter(Boolean);
          setAvailableUsers(Array.from(new Set(uNames)).sort());
        }
        if (groupsRes.status === 'fulfilled' && Array.isArray(groupsRes.value)) {
          const gNames = groupsRes.value
            .map((g: any) => (typeof g === 'string' ? g : g.name || ''))
            .filter(Boolean);
          setAvailableGroups(Array.from(new Set(gNames)).sort());
        }
      }).catch(err => {
        console.warn('Could not load server users/groups:', err);
      }).finally(() => {
        setIsLoadingAccounts(false);
      });
    }
  }, [isOpen, target, activeConnId]);

  if (!isOpen) return null;

  const items = target ? [target.name] : selectedFiles;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0 || !owner.trim()) return;
    setIsSubmitting(true);
    setError(null);
    try {
      for (const name of items) {
        const targetPath = (target?.name === name ? target.fullPath : undefined) || 
          (name.startsWith('/') ? name : (currentPath === '/' ? `/${name}` : `${currentPath}/${name}`));
        await sftpChown(activeConnId, targetPath, owner.trim(), group.trim());
      }
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(String(err?.message || err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const commonUsers = Array.from(new Set(['root', owner, ...availableUsers.slice(0, 4)].filter(Boolean)));
  const commonGroups = Array.from(new Set(['root', group, 'sudo', 'www-data', 'docker', ...availableGroups.slice(0, 3)].filter(Boolean)));

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-6 animate-in fade-in duration-150">
      <form onSubmit={handleSubmit} className="bg-[#1e1e2e] border border-white/10 rounded-3xl w-full max-w-sm p-6 space-y-4 shadow-2xl">
        <h3 className="font-bold text-base text-white flex items-center space-x-2">
          <Users className="w-5 h-5 text-purple-400" />
          <span>Change Ownership (chown)</span>
        </h3>
        <p className="text-xs text-gray-400">
          Modifying {items.length} item{items.length > 1 ? 's' : ''} in {currentPath}
        </p>

        {target?.owner && (
          <div className="bg-purple-500/10 border border-purple-500/20 rounded-xl px-3 py-1.5 flex items-center justify-between text-xs text-purple-300 font-mono">
            <span>Existing Owner:</span>
            <span className="font-bold text-white bg-black/40 px-2 py-0.5 rounded">{target.owner}</span>
          </div>
        )}

        {error && (
          <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-3 flex items-start space-x-2 text-rose-300 text-xs">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-3">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] text-gray-400 font-medium">New Owner (User)</label>
              {isLoadingAccounts && <span className="text-[10px] text-gray-500 animate-pulse">Loading server users...</span>}
            </div>
            <input
              type="text"
              autoFocus
              required
              disabled={isSubmitting}
              placeholder="e.g. root, ubuntu, www-data"
              list="server-users-list"
              value={owner}
              onChange={e => setOwner(e.target.value)}
              className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500 font-mono disabled:opacity-50"
            />
            <datalist id="server-users-list">
              {availableUsers.map(u => (
                <option key={u} value={u} />
              ))}
            </datalist>
            {commonUsers.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1.5">
                {commonUsers.map(u => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setOwner(u)}
                    className={`text-[10px] px-2 py-0.5 rounded-lg border transition-colors cursor-pointer ${
                      owner === u ? 'bg-purple-500/20 text-purple-300 border-purple-500/40' : 'bg-white/5 hover:bg-white/10 text-gray-400 border-white/5'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] text-gray-400 font-medium">New Group (Optional)</label>
              {isLoadingAccounts && <span className="text-[10px] text-gray-500 animate-pulse">Loading server groups...</span>}
            </div>
            <input
              type="text"
              disabled={isSubmitting}
              placeholder="e.g. root, ubuntu, www-data, docker"
              list="server-groups-list"
              value={group}
              onChange={e => setGroup(e.target.value)}
              className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500 font-mono disabled:opacity-50"
            />
            <datalist id="server-groups-list">
              {availableGroups.map(g => (
                <option key={g} value={g} />
              ))}
            </datalist>
            {commonGroups.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1.5">
                {commonGroups.map(g => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGroup(g)}
                    className={`text-[10px] px-2 py-0.5 rounded-lg border transition-colors cursor-pointer ${
                      group === g ? 'bg-purple-500/20 text-purple-300 border-purple-500/40' : 'bg-white/5 hover:bg-white/10 text-gray-400 border-white/5'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end space-x-2 pt-2">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs text-gray-400 hover:text-white"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="px-4 py-2 rounded-xl text-xs bg-purple-600 hover:bg-purple-500 text-white font-medium shadow-md flex items-center space-x-1.5 disabled:opacity-50"
          >
            {isSubmitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
            <span>Apply chown</span>
          </button>
        </div>
      </form>
    </div>
  );
};
