import React, { useState, useEffect, useMemo, useRef } from 'react';
import Editor from '@monaco-editor/react';
import {
  FileCode, Save, RotateCw, Check, X, AlertTriangle, Undo2, Sparkles,
  CheckCircle2, ShieldAlert, ShieldCheck, WrapText, Maximize2, Minimize2,
  Sliders, Trash2, Wand2, Layers, Cpu, Lock, Zap
} from 'lucide-react';
import {
  sshExec,
  serviceAction,
  sftpReadTextFile,
  sftpWriteTextFile,
} from '../../../lib/tauri-bridge';
import { useUserPrivilege } from '../../../lib/permissions';
import {
  sq,
  normalizeServiceName,
  parseSystemdUnit,
  upsertUnitDirective,
  insertSnippetInSection,
  SYSTEMD_DIRECTIVE_SUGGESTIONS,
  CREATE_FIELD_SUGGESTIONS,
  DirectiveCategory,
} from '../service-utils';
import { PortalModal } from '../../../components/PortalModal';

interface EditServiceModalProps {
  serviceName: string;
  activeConnId: string;
  onClose: () => void;
  onRestartService?: (serviceName: string) => Promise<void>;
  onReloadServices?: () => void;
  onRequestDelete?: (serviceName: string, filePath?: string) => void;
}

const CATEGORY_META: Record<DirectiveCategory | 'all', { label: string; badge: string }> = {
  all: { label: 'All Suggestions', badge: 'bg-white/10 text-gray-200 border-white/15' },
  lifecycle: { label: 'Lifecycle', badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35' },
  execution: { label: 'Execution', badge: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/35' },
  resources: { label: 'Resources', badge: 'bg-amber-500/20 text-amber-300 border-amber-500/35' },
  security: { label: 'Security', badge: 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/35' },
  dependencies: { label: 'Dependencies', badge: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/35' },
};

export default function EditServiceModal({
  serviceName,
  activeConnId,
  onClose,
  onRestartService,
  onReloadServices,
  onRequestDelete,
}: EditServiceModalProps) {
  const { isRoot, hasSudo, isSudoAuthenticated, executeWithSudoElevation } = useUserPrivilege(activeConnId);

  const [filePath, setFilePath] = useState<string>('');
  const [code, setCode] = useState<string>('');
  const [originalCode, setOriginalCode] = useState<string>('');
  const [editorMode, setEditorMode] = useState<'code' | 'visual'>('code');
  const [suggestionFilter, setSuggestionFilter] = useState<DirectiveCategory | 'all'>('all');

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isRestarting, setIsRestarting] = useState<boolean>(false);
  const [isValidating, setIsValidating] = useState<boolean>(false);
  const [validationNotice, setValidationNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const [permissionAlert, setPermissionAlert] = useState<{ title: string; message: string; path?: string } | null>(null);
  const [wordWrap, setWordWrap] = useState<boolean>(false);
  const [restartAfterSave, setRestartAfterSave] = useState<boolean>(true);
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);
  const [isMaximized, setIsMaximized] = useState<boolean>(false);

  const editorRef = useRef<any>(null);
  const editorContainerRef = useRef<HTMLDivElement>(null);

  const isDirty = code !== originalCode;
  const parsedUnit = useMemo(() => parseSystemdUnit(code), [code]);
  const isVendorSystemUnit = /^\/(usr\/)?lib\/systemd\/system\//.test(filePath);

  // Load service unit file content and detect exact file path inside Service Manager
  useEffect(() => {
    let isMounted = true;
    const fetchUnitFile = async () => {
      setIsLoading(true);
      setStatusMessage(null);
      setValidationNotice(null);
      try {
        const queryScript = `
          PATH_VAL=$(systemctl show -p FragmentPath --value ${sq(serviceName)} 2>/dev/null)
          if [ -z "$PATH_VAL" ] || [ ! -f "$PATH_VAL" ]; then
            CAT_PATH=$(systemctl cat ${sq(serviceName)} 2>/dev/null | head -n 1 | sed 's/^# //')
            if [ -n "$CAT_PATH" ] && [ -f "$CAT_PATH" ]; then
              PATH_VAL="$CAT_PATH"
            fi
          fi
          if [ -z "$PATH_VAL" ]; then
            if [ -f "/etc/systemd/system/${serviceName}.service" ]; then
              PATH_VAL="/etc/systemd/system/${serviceName}.service"
            elif [ -f "/etc/systemd/system/${normalizeServiceName(serviceName)}" ]; then
              PATH_VAL="/etc/systemd/system/${normalizeServiceName(serviceName)}"
            elif [ -f "/lib/systemd/system/${normalizeServiceName(serviceName)}" ]; then
              PATH_VAL="/lib/systemd/system/${normalizeServiceName(serviceName)}"
            elif [ -f "/usr/lib/systemd/system/${normalizeServiceName(serviceName)}" ]; then
              PATH_VAL="/usr/lib/systemd/system/${normalizeServiceName(serviceName)}"
            else
              PATH_VAL="/etc/systemd/system/${normalizeServiceName(serviceName)}"
            fi
          fi
          echo "SSHDESKTOP_UNIT_PATH:$PATH_VAL"
          if [ -f "$PATH_VAL" ]; then
            cat "$PATH_VAL" 2>/dev/null || echo "__SSHDESKTOP_READ_FALLBACK__"
          else
            systemctl cat ${sq(serviceName)} 2>/dev/null || true
          fi
        `;

        const res = await sshExec(activeConnId, queryScript);
        if (!isMounted) return;

        const out = res.stdout || '';
        const match = out.match(/^(?:SSHDESKTOP|CLOUDDESK)_UNIT_PATH:([^\r\n]+)\r?\n([\s\S]*)$/);
        if (match) {
          const detectedPath = match[1].trim();
          let content = match[2];
          if (content.trim() === '__SSHDESKTOP_READ_FALLBACK__' || !content.trim()) {
            const fallbackContent = await sftpReadTextFile(activeConnId, detectedPath).catch(() => '');
            content = fallbackContent || (content.trim() === '__SSHDESKTOP_READ_FALLBACK__' ? '' : content);
          }
          if (!isMounted) return;
          setFilePath(detectedPath);
          setCode(content);
          setOriginalCode(content);
        } else {
          const fallbackPath = `/etc/systemd/system/${normalizeServiceName(serviceName)}`;
          setFilePath(fallbackPath);
          setCode(out);
          setOriginalCode(out);
        }
      } catch (err: any) {
        if (!isMounted) return;
        setStatusMessage({
          text: `Failed to load unit file: ${err?.message || err}`,
          isError: true,
        });
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    fetchUnitFile();
    return () => { isMounted = false; };
  }, [serviceName, activeConnId]);

  const handleInsertSuggestion = (section: 'Unit' | 'Service' | 'Install', snippet: string, label: string) => {
    setCode(prev => insertSnippetInSection(prev, section, snippet));
    setValidationNotice({ ok: true, text: `Applied suggestion '${label}' into [${section}] section` });
    setTimeout(() => setValidationNotice(null), 3000);
  };

  const updateDirective = (section: 'Unit' | 'Service' | 'Install', key: string, value: string) => {
    setCode(prev => upsertUnitDirective(prev, section, key, value));
  };

  const toggleHardeningFlag = (key: 'NoNewPrivileges' | 'PrivateTmp' | 'ProtectSystem', enabled: boolean) => {
    const val = enabled ? (key === 'ProtectSystem' ? 'full' : 'true') : '';
    updateDirective('Service', key, val);
  };

  const handleVerifySyntax = async () => {
    if (!code.trim()) return;
    setIsValidating(true);
    setValidationNotice(null);
    const tmpVerify = `/tmp/.sshdesktop_verify_${Date.now()}.service`;
    try {
      await sftpWriteTextFile(activeConnId, tmpVerify, code);
      const res = await sshExec(
        activeConnId,
        `systemd-analyze verify ${sq(tmpVerify)} 2>&1; EC=$?; rm -f -- ${sq(tmpVerify)} 2>/dev/null || true; exit $EC`
      );
      const output = (res.stdout || res.stderr || '').trim();
      if (res.exit_code === 0 && !output.toLowerCase().includes('error')) {
        setValidationNotice({
          ok: true,
          text: 'Systemd syntax check passed cleanly (systemd-analyze verify).',
        });
      } else {
        setValidationNotice({
          ok: res.exit_code === 0,
          text: output || `Verification exited with code ${res.exit_code}`,
        });
      }
    } catch (err: any) {
      setValidationNotice({
        ok: false,
        text: `Could not run systemd-analyze verify: ${err?.message || err}`,
      });
    } finally {
      setIsValidating(false);
    }
  };

  const handleSave = async () => {
    if (!filePath) return;
    if (!hasSudo && !isRoot) {
      setPermissionAlert({
        title: 'Administrator Privileges Required',
        message: 'Editing systemd unit files requires sudo or root permissions on the server.',
        path: filePath,
      });
      return;
    }

    setIsSaving(true);
    setStatusMessage(null);
    setSaveSuccess(false);
    setPermissionAlert(null);

    const saveOperation = async () => {
      // Save atomically via sftpWriteTextFile (uses run_cmd_priv / runRemotePrivExec with sudo -S support & mode preservation)
      await sftpWriteTextFile(activeConnId, filePath, code);
      // Reload systemd daemon via privileged serviceAction (supports passworded sudo)
      await serviceAction(activeConnId, normalizeServiceName(serviceName), 'daemon-reload');
      return true;
    };

    try {
      let saved: boolean | null = null;
      if (!isRoot && !isSudoAuthenticated && hasSudo) {
        saved = await executeWithSudoElevation(`Save unit '${serviceName}'`, saveOperation, 'Service Manager');
      } else {
        try {
          saved = await saveOperation();
        } catch (err: any) {
          const msg = String(err?.message || err);
          if (hasSudo && !isRoot && /interactive authentication|sudo password required|permission denied|a password is required/i.test(msg)) {
            saved = await executeWithSudoElevation(`Save unit '${serviceName}'`, saveOperation, 'Service Manager');
          } else {
            throw err;
          }
        }
      }

      if (!saved) {
        setStatusMessage({ text: 'Save cancelled: sudo authentication was not completed.', isError: true });
        return;
      }

      setOriginalCode(code);
      setSaveSuccess(true);
      setStatusMessage({
        text: `Unit file saved & systemd daemon reloaded (${filePath})`,
        isError: false,
      });

      if (restartAfterSave) {
        setIsRestarting(true);
        try {
          if (onRestartService) {
            await onRestartService(serviceName);
          } else {
            await serviceAction(activeConnId, serviceName, 'restart');
          }
          setStatusMessage({
            text: `Saved, daemon-reloaded, and restarted '${serviceName}' successfully!`,
            isError: false,
          });
        } catch (rstErr: any) {
          setStatusMessage({
            text: `Saved & reloaded daemon, but restart failed: ${rstErr?.message || rstErr}`,
            isError: true,
          });
        } finally {
          setIsRestarting(false);
        }
      }

      if (onReloadServices) {
        onReloadServices();
      }

      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err: any) {
      const errMsg = String(err?.message || err);
      const isPerm = /permission denied|not in sudoers|is not allowed to execute|password is required|authentication failure|sudoers|terminal is required|polkit|access denied|interactive authentication/i.test(errMsg);

      setStatusMessage({
        text: isPerm
          ? `Permission Denied: Administrator (sudo) privileges required to edit '${filePath}'.`
          : `Failed to save unit file: ${errMsg}`,
        isError: true,
      });

      if (isPerm) {
        setPermissionAlert({
          title: 'Permission Denied',
          message: `Administrator (sudo) privileges are required to save changes to this systemd unit file.\n\nPlease verify that your user account has sudo privileges or unlock sudo authentication.\n\nServer response:\n${errMsg}`,
          path: filePath,
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const lines = code.split('\n');
  const filteredSuggestions = SYSTEMD_DIRECTIVE_SUGGESTIONS.filter(
    s => suggestionFilter === 'all' || s.category === suggestionFilter
  );

  // Force Monaco layout recalculation when switching to Unit Code tab, maximizing, or resizing
  useEffect(() => {
    if (editorMode !== 'code' || isLoading) return;
    const triggerLayout = () => {
      requestAnimationFrame(() => {
        editorRef.current?.layout();
      });
    };
    triggerLayout();
    const timer = setTimeout(triggerLayout, 80);

    const container = editorContainerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') {
      return () => clearTimeout(timer);
    }
    const observer = new ResizeObserver(() => triggerLayout());
    observer.observe(container);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [editorMode, isMaximized, isLoading, statusMessage, validationNotice]);

  return (
    <PortalModal
      isOpen={Boolean(serviceName)}
      onClose={onClose}
      contentClassName={
        isMaximized
          ? 'w-[96%] h-[96%] max-w-[96%] max-h-[96%]'
          : 'w-[980px] max-w-[94%] h-[660px] max-h-[92%]'
      }
    >
      <div
        className={`bg-[#181a28] border border-white/20 w-full h-full flex flex-col shadow-2xl overflow-hidden text-[#cdd6f4] relative transition-all duration-150 ${
          isMaximized ? 'rounded-xl' : 'rounded-2xl'
        }`}
      >
        {/* Colorful Gradient Title Bar */}
        <div className="bg-gradient-to-r from-[#14172a] via-[#171a30] to-[#1a152e] border-b border-white/[0.08] px-4 py-2.5 flex items-center justify-between shrink-0 gap-2">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500/30 via-blue-500/25 to-purple-500/30 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shadow-lg shadow-cyan-500/10 shrink-0">
              <FileCode className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                <span className="font-mono font-bold text-sm text-white truncate">{serviceName}</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-gradient-to-r from-cyan-500/20 to-blue-500/20 border border-cyan-400/35 text-cyan-200 font-mono">
                  In-App Unit Studio
                </span>
                {isVendorSystemUnit && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/35 text-amber-200 font-sans">
                    Vendor Unit
                  </span>
                )}
                {!isRoot && hasSudo && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-indigo-200 font-sans flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3 text-indigo-300" />
                    <span>Sudo Save</span>
                  </span>
                )}
                {isDirty && (
                  <span className="w-2 h-2 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]" title="Unsaved changes" />
                )}
              </div>
              <div className="font-mono text-[11px] text-gray-400 truncate max-w-md" title={filePath}>
                {filePath || 'Detecting unit file path...'}
              </div>
            </div>
          </div>

          <div className="flex items-center space-x-2 shrink-0">
            {/* Dual Mode Switcher: Visual Studio vs Code Editor */}
            <div className="flex items-center bg-black/40 p-0.5 rounded-xl border border-white/10">
              <button
                type="button"
                onClick={() => setEditorMode('visual')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium flex items-center space-x-1.5 transition-all cursor-pointer ${
                  editorMode === 'visual'
                    ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                <Sliders className="w-3 h-3" />
                <span>Visual Sections</span>
              </button>
              <button
                type="button"
                onClick={() => setEditorMode('code')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium flex items-center space-x-1.5 transition-all cursor-pointer ${
                  editorMode === 'code'
                    ? 'bg-gradient-to-r from-cyan-600 to-blue-600 text-white shadow'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                <FileCode className="w-3 h-3" />
                <span>Unit Code</span>
              </button>
            </div>

            {/* Verify Syntax Button */}
            <button
              type="button"
              onClick={handleVerifySyntax}
              disabled={isValidating || isLoading}
              className="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[11px] text-emerald-300 font-medium flex items-center space-x-1 transition-colors cursor-pointer disabled:opacity-50"
              title="Run systemd-analyze verify on the server"
            >
              <Wand2 className={`w-3.5 h-3.5 ${isValidating ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{isValidating ? 'Checking...' : 'Validate'}</span>
            </button>

            {/* Maximize / Restore Toggle */}
            <button
              type="button"
              onClick={() => setIsMaximized(!isMaximized)}
              className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-gray-300 hover:text-white flex items-center transition-colors cursor-pointer"
              title={isMaximized ? 'Restore Modal Size' : 'Maximize Modal Size'}
            >
              {isMaximized ? <Minimize2 className="w-3.5 h-3.5 text-cyan-400" /> : <Maximize2 className="w-3.5 h-3.5 text-cyan-400" />}
            </button>

            {/* Close Button */}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 hover:bg-white/10 rounded-xl text-gray-400 hover:text-white transition-colors cursor-pointer"
              title="Close (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Colorful Categorized Directive Suggestions Ribbon */}
        <div className="bg-[#131524] border-b border-white/[0.06] px-4 py-2 space-y-1.5 shrink-0">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center space-x-1.5 overflow-x-auto scrollbar-none">
              <span className="text-[11px] text-amber-300 font-semibold flex items-center space-x-1 mr-1 shrink-0">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>Smart Suggestions:</span>
              </span>
              {(Object.keys(CATEGORY_META) as Array<DirectiveCategory | 'all'>).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSuggestionFilter(cat)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-all cursor-pointer shrink-0 ${
                    suggestionFilter === cat
                      ? `${CATEGORY_META[cat].badge} shadow-sm`
                      : 'bg-white/[0.03] text-gray-400 border-white/5 hover:text-white'
                  }`}
                >
                  {CATEGORY_META[cat].label}
                </button>
              ))}
            </div>

            <div className="flex items-center space-x-2 shrink-0">
              {editorMode === 'code' && (
                <button
                  type="button"
                  onClick={() => setWordWrap(!wordWrap)}
                  className={`px-2 py-0.5 rounded-lg text-[11px] flex items-center space-x-1 border transition-colors cursor-pointer ${
                    wordWrap
                      ? 'bg-blue-600/20 border-blue-500/40 text-blue-300'
                      : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                  }`}
                >
                  <WrapText className="w-3 h-3" />
                  <span>Wrap</span>
                </button>
              )}
              {isDirty && (
                <button
                  type="button"
                  onClick={() => setCode(originalCode)}
                  className="px-2 py-0.5 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] text-gray-400 hover:text-amber-300 flex items-center space-x-1 border border-white/10 transition-colors cursor-pointer"
                  title="Discard unwritten changes"
                >
                  <Undo2 className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center space-x-1.5 overflow-x-auto pb-0.5 scrollbar-thin">
            {filteredSuggestions.map(item => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleInsertSuggestion(item.section, item.snippet, item.label)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-all cursor-pointer shrink-0 flex items-center space-x-1 ${item.chipClass}`}
                title={`${item.description} (Inserts into [${item.section}])`}
              >
                <Zap className="w-3 h-3 opacity-80" />
                <span>+ {item.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Validation & Status Banners */}
        {validationNotice && (
          <div className={`px-4 py-1.5 text-xs flex items-center justify-between shrink-0 border-b ${
            validationNotice.ok
              ? 'bg-cyan-500/15 text-cyan-200 border-cyan-500/30'
              : 'bg-amber-500/15 text-amber-200 border-amber-500/30'
          }`}>
            <div className="flex items-center space-x-2 font-mono text-[11px]">
              <Wand2 className="w-3.5 h-3.5 shrink-0" />
              <span>{validationNotice.text}</span>
            </div>
            <button onClick={() => setValidationNotice(null)} className="text-gray-400 hover:text-white cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {statusMessage && (
          <div className={`px-4 py-2 text-xs flex items-center justify-between shrink-0 border-b ${
            statusMessage.isError
              ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
              : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
          }`}>
            <div className="flex items-center space-x-2 font-mono">
              {statusMessage.isError ? (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span>{statusMessage.text}</span>
            </div>
            <button onClick={() => setStatusMessage(null)} className="text-gray-400 hover:text-white cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Main Workspace: Visual Sections Form OR Monaco Unit Code */}
        <div className="flex-1 min-h-[280px] min-w-0 bg-[#0d0f18] relative overflow-hidden flex flex-col">
          {isLoading ? (
            <div className="w-full h-full flex flex-col items-center justify-center space-y-3 text-gray-400">
              <RotateCw className="w-6 h-6 animate-spin text-cyan-400" />
              <span className="font-sans text-xs">Loading unit file from {filePath || 'server'}...</span>
            </div>
          ) : editorMode === 'visual' ? (
            <div className="h-full overflow-y-auto p-5 space-y-4 scrollbar-thin text-xs">
              {/* [Unit] Card */}
              <div className="rounded-2xl bg-gradient-to-br from-violet-500/10 to-indigo-500/5 border border-violet-500/25 p-4 space-y-3">
                <div className="flex items-center space-x-2 text-violet-300 font-bold text-xs">
                  <Layers className="w-4 h-4 text-violet-400" />
                  <span className="font-mono">[Unit] Metadata & Dependencies</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-gray-300 mb-1">Description</label>
                    <input
                      type="text"
                      value={parsedUnit.description}
                      onChange={e => updateDirective('Unit', 'Description', e.target.value)}
                      placeholder="Service description..."
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-white focus:outline-none focus:border-violet-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-gray-300 mb-1">After (Startup Order)</label>
                    <input
                      type="text"
                      value={parsedUnit.after}
                      onChange={e => updateDirective('Unit', 'After', e.target.value)}
                      placeholder="network-online.target"
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-white font-mono focus:outline-none focus:border-violet-400"
                    />
                  </div>
                </div>
              </div>

              {/* [Service] Card */}
              <div className="rounded-2xl bg-gradient-to-br from-cyan-500/10 to-blue-500/5 border border-cyan-500/25 p-4 space-y-3">
                <div className="flex items-center space-x-2 text-cyan-300 font-bold text-xs">
                  <Cpu className="w-4 h-4 text-cyan-400" />
                  <span className="font-mono">[Service] Runtime Execution & Recovery</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-gray-300 mb-1">Service Type</label>
                    <select
                      value={parsedUnit.type || 'simple'}
                      onChange={e => updateDirective('Service', 'Type', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#0e111d] border border-white/10 text-white font-mono focus:outline-none focus:border-cyan-400"
                    >
                      <option value="simple">simple (Default)</option>
                      <option value="exec">exec</option>
                      <option value="forking">forking (PID daemon)</option>
                      <option value="oneshot">oneshot</option>
                      <option value="notify">notify</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-gray-300 mb-1">Run User</label>
                    <input
                      type="text"
                      value={parsedUnit.user}
                      onChange={e => updateDirective('Service', 'User', e.target.value)}
                      placeholder="root or www-data"
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-white font-mono focus:outline-none focus:border-cyan-400"
                    />
                    <div className="flex flex-wrap gap-1 mt-1">
                      {CREATE_FIELD_SUGGESTIONS.users.slice(0, 4).map(u => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => updateDirective('Service', 'User', u)}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25 font-mono cursor-pointer"
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] text-gray-300 mb-1">Restart Policy</label>
                    <select
                      value={parsedUnit.restart || 'on-failure'}
                      onChange={e => updateDirective('Service', 'Restart', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#0e111d] border border-white/10 text-white font-mono focus:outline-none focus:border-cyan-400"
                    >
                      <option value="always">always</option>
                      <option value="on-failure">on-failure</option>
                      <option value="on-abnormal">on-abnormal</option>
                      <option value="no">no</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-gray-300 mb-1">WorkingDirectory</label>
                    <input
                      type="text"
                      value={parsedUnit.workingDirectory}
                      onChange={e => updateDirective('Service', 'WorkingDirectory', e.target.value)}
                      placeholder="/var/www/app"
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-white font-mono focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-gray-300 mb-1">RestartSec / LimitNOFILE</label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={parsedUnit.restartSec}
                        onChange={e => updateDirective('Service', 'RestartSec', e.target.value)}
                        placeholder="5s"
                        className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-white font-mono focus:outline-none focus:border-cyan-400"
                      />
                      <input
                        type="text"
                        value={parsedUnit.limitNoFile}
                        onChange={e => updateDirective('Service', 'LimitNOFILE', e.target.value)}
                        placeholder="65535"
                        className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-white font-mono focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-gray-300 mb-1">ExecStart (Main Command)</label>
                  <input
                    type="text"
                    value={parsedUnit.execStart}
                    onChange={e => updateDirective('Service', 'ExecStart', e.target.value)}
                    placeholder="/usr/bin/node server.js"
                    className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-emerald-300 font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-gray-300 mb-1">ExecReload (Graceful Reload Command)</label>
                  <input
                    type="text"
                    value={parsedUnit.execReload}
                    onChange={e => updateDirective('Service', 'ExecReload', e.target.value)}
                    placeholder="/bin/kill -HUP $MAINPID"
                    className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-white font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>

              {/* Security & [Install] Row */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-gradient-to-br from-fuchsia-500/10 to-purple-500/5 border border-fuchsia-500/25 p-4 space-y-2.5">
                  <div className="flex items-center space-x-2 text-fuchsia-300 font-bold text-xs">
                    <Lock className="w-4 h-4 text-fuchsia-400" />
                    <span className="font-mono">Security Hardening</span>
                  </div>
                  <label className="flex items-center space-x-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={parsedUnit.noNewPrivileges}
                      onChange={e => toggleHardeningFlag('NoNewPrivileges', e.target.checked)}
                      className="rounded bg-white/10 border-white/20 text-fuchsia-500 focus:ring-0"
                    />
                    <span className="text-gray-200 font-mono text-[11px]">NoNewPrivileges=true</span>
                  </label>
                  <label className="flex items-center space-x-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={parsedUnit.privateTmp}
                      onChange={e => toggleHardeningFlag('PrivateTmp', e.target.checked)}
                      className="rounded bg-white/10 border-white/20 text-fuchsia-500 focus:ring-0"
                    />
                    <span className="text-gray-200 font-mono text-[11px]">PrivateTmp=true</span>
                  </label>
                  <label className="flex items-center space-x-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={parsedUnit.protectSystem}
                      onChange={e => toggleHardeningFlag('ProtectSystem', e.target.checked)}
                      className="rounded bg-white/10 border-white/20 text-fuchsia-500 focus:ring-0"
                    />
                    <span className="text-gray-200 font-mono text-[11px]">ProtectSystem=full</span>
                  </label>
                </div>

                <div className="rounded-2xl bg-gradient-to-br from-emerald-500/10 to-teal-500/5 border border-emerald-500/25 p-4 space-y-2.5">
                  <div className="flex items-center space-x-2 text-emerald-300 font-bold text-xs">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span className="font-mono">[Install] Boot Target</span>
                  </div>
                  <div>
                    <label className="block text-[11px] text-gray-300 mb-1">WantedBy</label>
                    <input
                      type="text"
                      value={parsedUnit.wantedBy}
                      onChange={e => updateDirective('Install', 'WantedBy', e.target.value)}
                      placeholder="multi-user.target"
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-emerald-300 font-mono focus:outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div ref={editorContainerRef} className="flex-1 min-h-[280px] w-full h-full font-mono text-xs select-text relative">
              <Editor
                height="100%"
                width="100%"
                language="ini"
                theme="vs-dark"
                value={code}
                loading={
                  <div className="w-full h-full flex items-center justify-center text-cyan-300 text-xs font-sans">
                    Initializing unit code editor...
                  </div>
                }
                onMount={(editor) => {
                  editorRef.current = editor;
                  requestAnimationFrame(() => editor.layout());
                  setTimeout(() => editor.layout(), 60);
                }}
                onChange={(val) => setCode(val ?? '')}
                options={{
                  fontSize: 12,
                  fontFamily: "'JetBrains Mono', 'Fira Code', 'Menlo', 'Monaco', monospace",
                  minimap: { enabled: isMaximized },
                  scrollBeyondLastLine: false,
                  wordWrap: wordWrap ? 'on' : 'off',
                  automaticLayout: true,
                  lineNumbers: 'on',
                  padding: { top: 10, bottom: 10 },
                }}
              />
            </div>
          )}
        </div>

        {/* Bottom Action Footer */}
        <div className="bg-[#121420] border-t border-white/[0.08] px-4 py-2.5 flex items-center justify-between text-xs shrink-0 gap-2 flex-wrap">
          <div className="flex items-center space-x-3 text-gray-400">
            <span className="font-mono">{lines.length} lines</span>
            <span>·</span>
            <span className="font-mono">{code.length} chars</span>
            <span>·</span>
            <label className="flex items-center space-x-1.5 cursor-pointer text-gray-300 hover:text-white select-none">
              <input
                type="checkbox"
                checked={restartAfterSave}
                onChange={e => setRestartAfterSave(e.target.checked)}
                className="rounded bg-white/10 border-white/20 text-cyan-500 focus:ring-0"
              />
              <span>Restart service after save</span>
            </label>
          </div>

          <div className="flex items-center space-x-2">
            {onRequestDelete && (
              <button
                type="button"
                onClick={() => onRequestDelete(serviceName, filePath)}
                disabled={isSaving}
                className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/30 text-rose-300 font-medium transition-colors flex items-center space-x-1.5 cursor-pointer"
                title="Stop, disable, and remove this systemd unit file"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove Service</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white font-medium transition-colors cursor-pointer"
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || isLoading || !filePath}
              className={`px-4 py-1.5 rounded-xl font-semibold flex items-center space-x-1.5 shadow-lg transition-all active:scale-95 cursor-pointer ${
                saveSuccess
                  ? 'bg-emerald-600 text-white'
                  : isDirty
                  ? 'bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white shadow-blue-600/30'
                  : 'bg-white/15 hover:bg-white/20 text-white'
              }`}
            >
              {isSaving || isRestarting ? (
                <>
                  <RotateCw className="w-3.5 h-3.5 animate-spin" />
                  <span>{isRestarting ? 'Restarting...' : 'Saving & Reloading...'}</span>
                </>
              ) : saveSuccess ? (
                <>
                  <Check className="w-3.5 h-3.5 text-white" />
                  <span>Saved!</span>
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Unit &amp; Reload Daemon</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Permission Denied Alert Dialog */}
        {permissionAlert && (
          <div
            className="absolute inset-0 z-[60] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150 rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#1a1c2b] border border-rose-500/30 rounded-2xl max-w-md w-full shadow-2xl p-5 text-gray-200 flex flex-col space-y-4">
              <div className="flex items-start space-x-3">
                <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm font-bold text-white mb-1">{permissionAlert.title}</h3>
                  <p className="text-xs text-gray-300 leading-relaxed whitespace-pre-wrap font-sans">
                    {permissionAlert.message}
                  </p>
                  {permissionAlert.path && (
                    <div className="mt-2 text-[11px] font-mono bg-black/40 px-2.5 py-1.5 rounded-lg border border-white/10 text-rose-300 break-all select-text">
                      {permissionAlert.path}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex justify-end pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setPermissionAlert(null)}
                  className="px-4 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </PortalModal>
  );
}
