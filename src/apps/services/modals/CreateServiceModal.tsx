import React, { useState, useEffect } from 'react';
import Editor from '@monaco-editor/react';
import {
  Plus, X, FileCode, RotateCw, Sparkles, AlertTriangle, ShieldCheck,
  Wand2, Lock, Zap, Undo2
} from 'lucide-react';
import { sshExec, sftpWriteTextFile, serviceAction } from '../../../lib/tauri-bridge';
import { useUserPrivilege } from '../../../lib/permissions';
import {
  sq,
  SERVICE_TEMPLATES,
  ServiceTemplateType,
  SYSTEMD_DIRECTIVE_SUGGESTIONS,
  CREATE_FIELD_SUGGESTIONS,
  isValidServiceName,
  normalizeServiceName,
  insertSnippetInSection,
} from '../service-utils';
import { PortalModal } from '../../../components/PortalModal';

interface CreateServiceModalProps {
  activeConnId: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (serviceName: string) => void;
}

export default function CreateServiceModal({
  activeConnId,
  isOpen,
  onClose,
  onSuccess,
}: CreateServiceModalProps) {
  const { isRoot, hasSudo, isSudoAuthenticated, executeWithSudoElevation } = useUserPrivilege(activeConnId);

  const [templateType, setTemplateType] = useState<ServiceTemplateType>('node');
  const [serviceName, setServiceName] = useState('');
  const [description, setDescription] = useState('');
  const [user, setUser] = useState('www-data');
  const [workingDir, setWorkingDir] = useState('/var/www/my-app');
  const [execStart, setExecStart] = useState('/usr/bin/node server.js');
  const [restartPolicy, setRestartPolicy] = useState<'always' | 'on-failure' | 'no'>('always');
  const [envVars, setEnvVars] = useState('NODE_ENV=production\nPORT=3000');
  const [hardening, setHardening] = useState(false);
  const [enableAtBoot, setEnableAtBoot] = useState(true);
  const [startImmediately, setStartImmediately] = useState(true);

  const [unitCode, setUnitCode] = useState('');
  const [isCustomCode, setIsCustomCode] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Update defaults when template changes
  useEffect(() => {
    const tmpl = SERVICE_TEMPLATES[templateType];
    setUser(tmpl.defaultUser);
    setWorkingDir(tmpl.defaultWorkingDir);
    setExecStart(tmpl.defaultExecStart);
    setRestartPolicy(tmpl.restartPolicy);
    setEnvVars(tmpl.defaultEnv);
    setIsCustomCode(false);
    setValidationResult(null);
  }, [templateType]);

  // Sync unitCode whenever builder inputs change unless user switched to manual edits
  useEffect(() => {
    if (isCustomCode) return;
    const tmpl = SERVICE_TEMPLATES[templateType];
    const generated = tmpl.generateUnitContent({
      serviceName: serviceName || 'my-app.service',
      description: description || `${serviceName || 'my-app'} service`,
      user,
      workingDir,
      execStart,
      restartPolicy,
      envVars,
      hardening,
    });
    setUnitCode(generated);
  }, [templateType, serviceName, description, user, workingDir, execStart, restartPolicy, envVars, hardening, isCustomCode]);

  if (!isOpen) return null;

  const activeTemplate = SERVICE_TEMPLATES[templateType];

  const handleInsertSuggestion = (section: 'Unit' | 'Service' | 'Install', snippet: string) => {
    setIsCustomCode(true);
    setUnitCode(prev => insertSnippetInSection(prev, section, snippet));
  };

  const handleResyncFromForm = () => {
    setIsCustomCode(false);
    const generated = activeTemplate.generateUnitContent({
      serviceName: serviceName || 'my-app.service',
      description: description || `${serviceName || 'my-app'} service`,
      user,
      workingDir,
      execStart,
      restartPolicy,
      envVars,
      hardening,
    });
    setUnitCode(generated);
  };

  const handleVerifySyntax = async () => {
    if (!unitCode.trim()) return;
    setIsValidating(true);
    setValidationResult(null);
    const tmpVerify = `/tmp/.sshdesktop_verify_${Date.now()}.service`;
    try {
      await sftpWriteTextFile(activeConnId, tmpVerify, unitCode);
      const res = await sshExec(
        activeConnId,
        `systemd-analyze verify ${sq(tmpVerify)} 2>&1; EC=$?; rm -f -- ${sq(tmpVerify)} 2>/dev/null || true; exit $EC`
      );
      const out = (res.stdout || res.stderr || '').trim();
      if (res.exit_code === 0 && !out.toLowerCase().includes('error')) {
        setValidationResult({ ok: true, text: 'Syntax OK — systemd-analyze verify passed cleanly.' });
      } else {
        setValidationResult({ ok: res.exit_code === 0, text: out || `Verification returned code ${res.exit_code}` });
      }
    } catch (err: any) {
      setValidationResult({ ok: false, text: err?.message || String(err) });
    } finally {
      setIsValidating(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanName = normalizeServiceName(serviceName);
    if (!isValidServiceName(cleanName)) {
      setErrorMessage('Invalid service unit name. Use letters, numbers, hyphens, dots, or underscores (e.g., my-api.service).');
      return;
    }

    if (!hasSudo && !isRoot) {
      setErrorMessage('Administrator (sudo) or root privileges are required to create systemd services.');
      return;
    }

    const filePath = `/etc/systemd/system/${cleanName}`;
    setIsSubmitting(true);

    const createOperation = async () => {
      // 1. Write unit file with sudo fallback & 0644 permissions via sftpWriteTextFile
      await sftpWriteTextFile(activeConnId, filePath, unitCode);
      // 2. Reload systemd daemon
      await serviceAction(activeConnId, cleanName, 'daemon-reload');
      // 3. Optionally enable at boot
      if (enableAtBoot) {
        await serviceAction(activeConnId, cleanName, 'enable');
      }
      // 4. Optionally start immediately
      if (startImmediately) {
        await serviceAction(activeConnId, cleanName, 'start');
      }
      return true;
    };

    try {
      let created: boolean | null = null;
      if (!isRoot && !isSudoAuthenticated && hasSudo) {
        created = await executeWithSudoElevation(`Create & install '${cleanName}'`, createOperation, 'Service Manager');
      } else {
        try {
          created = await createOperation();
        } catch (err: any) {
          const msg = String(err?.message || err);
          if (hasSudo && !isRoot && /interactive authentication|sudo password required|permission denied|a password is required/i.test(msg)) {
            created = await executeWithSudoElevation(`Create & install '${cleanName}'`, createOperation, 'Service Manager');
          } else {
            throw err;
          }
        }
      }

      if (!created) {
        setErrorMessage('Creation cancelled: sudo authentication was not completed.');
        return;
      }

      onSuccess(cleanName);
      onClose();
    } catch (err: any) {
      setErrorMessage(err?.message || String(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <PortalModal
      isOpen={isOpen}
      onClose={onClose}
      contentClassName="w-[980px] max-w-[94%] h-[660px] max-h-[92%]"
    >
      <div className="bg-[#181a28] border border-white/20 rounded-3xl w-full h-full flex flex-col shadow-2xl overflow-hidden text-[#cdd6f4]">
        {/* Colorful Gradient Title Bar */}
        <div className="bg-gradient-to-r from-[#13172b] via-[#171832] to-[#1f1635] border-b border-white/[0.08] px-5 py-3.5 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-3">
            <div className={`w-9 h-9 rounded-2xl bg-gradient-to-br ${activeTemplate.gradientClass} flex items-center justify-center text-white shadow-lg`}>
              <Plus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-sm text-white flex items-center space-x-2">
                <span>Create Systemd Service Unit</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-gradient-to-r from-emerald-500/25 to-cyan-500/25 border border-emerald-400/40 text-emerald-200 font-mono">
                  Studio Builder
                </span>
                {!isRoot && hasSudo && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-indigo-200 font-sans flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3" />
                    <span>Sudo Ready</span>
                  </span>
                )}
              </h2>
              <p className="text-xs text-gray-400">
                Choose a runtime template, pick smart suggestions, validate syntax, and deploy to <code className="text-cyan-300">/etc/systemd/system</code>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 hover:bg-white/10 rounded-xl text-gray-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Colorful Template Selector Ribbon */}
        <div className="bg-[#131524] border-b border-white/[0.06] px-5 py-2.5 flex items-center space-x-2 overflow-x-auto shrink-0 scrollbar-thin">
          <span className="text-xs font-semibold text-amber-300 mr-1 shrink-0 flex items-center space-x-1">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Templates:</span>
          </span>
          {(Object.keys(SERVICE_TEMPLATES) as ServiceTemplateType[]).map((tKey) => {
            const tmpl = SERVICE_TEMPLATES[tKey];
            const isSelected = templateType === tKey;
            return (
              <button
                key={tKey}
                type="button"
                onClick={() => setTemplateType(tKey)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium shrink-0 transition-all flex items-center space-x-1.5 border cursor-pointer ${
                  isSelected
                    ? `bg-gradient-to-r ${tmpl.badgeColor} shadow-md font-semibold scale-[1.02]`
                    : 'bg-white/[0.04] border-white/10 text-gray-400 hover:text-white hover:bg-white/10'
                }`}
                title={tmpl.description}
              >
                <span>{tmpl.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Main Body */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Left Form: Builder Inputs + Quick Suggestions */}
          <div className="w-full md:w-1/2 max-h-[50%] md:max-h-full p-5 overflow-y-auto space-y-3.5 border-b md:border-b-0 md:border-r border-white/[0.08] scrollbar-thin text-xs">
            {errorMessage && (
              <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 flex items-start space-x-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{errorMessage}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-gray-200 mb-1">
                Service Unit Name <span className="text-rose-400">*</span>
              </label>
              <div className="flex items-center space-x-2">
                <input
                  type="text"
                  required
                  placeholder="e.g. backend-api or web-worker"
                  value={serviceName}
                  onChange={e => setServiceName(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white font-mono text-xs focus:outline-none focus:border-cyan-400"
                />
                <span className="px-2 py-1.5 rounded-lg bg-white/5 border border-white/10 text-cyan-300 font-mono text-xs">.service</span>
              </div>
              <p className="text-[11px] text-gray-500 mt-1 font-mono">
                Target: <span className="text-gray-300">/etc/systemd/system/{normalizeServiceName(serviceName || 'my-service')}</span>
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-200 mb-1">Description</label>
              <input
                type="text"
                placeholder={`e.g. ${activeTemplate.label} Server`}
                value={description}
                onChange={e => setDescription(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white text-xs focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-gray-200 mb-1">Run as User</label>
                <input
                  type="text"
                  value={user}
                  onChange={e => setUser(e.target.value)}
                  placeholder="www-data, ubuntu, root..."
                  className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white font-mono text-xs focus:outline-none focus:border-cyan-400"
                />
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {CREATE_FIELD_SUGGESTIONS.users.map(u => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => setUser(u)}
                      className={`text-[10px] px-1.5 py-0.5 rounded-md font-mono border transition-colors cursor-pointer ${
                        user === u
                          ? 'bg-cyan-500/25 border-cyan-400/50 text-cyan-200'
                          : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-200 mb-1">Restart Policy</label>
                <select
                  value={restartPolicy}
                  onChange={e => setRestartPolicy(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl bg-[#111320] border border-white/15 text-white text-xs focus:outline-none focus:border-cyan-400"
                >
                  <option value="always">always (Auto-Recovery)</option>
                  <option value="on-failure">on-failure (Crash Only)</option>
                  <option value="no">no (Single Run)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-200 mb-1">Working Directory</label>
              <input
                type="text"
                value={workingDir}
                onChange={e => setWorkingDir(e.target.value)}
                placeholder="e.g. /var/www/my-app"
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white font-mono text-xs focus:outline-none focus:border-cyan-400"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {CREATE_FIELD_SUGGESTIONS.workingDirs.map(dir => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => setWorkingDir(dir)}
                    className="text-[10px] px-1.5 py-0.5 rounded-md bg-violet-500/15 border border-violet-500/25 text-violet-300 hover:bg-violet-500/25 font-mono cursor-pointer"
                  >
                    {dir}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-200 mb-1">
                ExecStart (Start Command) <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                required
                value={execStart}
                onChange={e => setExecStart(e.target.value)}
                placeholder="e.g. /usr/bin/node index.js"
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-emerald-300 font-mono text-xs focus:outline-none focus:border-emerald-400"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {CREATE_FIELD_SUGGESTIONS.execStarts.map(preset => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setExecStart(preset.cmd)}
                    className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/25 text-emerald-300 hover:bg-emerald-500/25 font-sans cursor-pointer"
                    title={preset.cmd}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-gray-200">
                  Environment Variables (KEY=VALUE)
                </label>
                <div className="flex items-center space-x-1">
                  {CREATE_FIELD_SUGGESTIONS.envPresets.map(ep => (
                    <button
                      key={ep.label}
                      type="button"
                      onClick={() => setEnvVars(ep.value)}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/25 text-amber-300 hover:bg-amber-500/25 cursor-pointer"
                    >
                      {ep.label}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={3}
                value={envVars}
                onChange={e => setEnvVars(e.target.value)}
                placeholder="KEY=VALUE"
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white font-mono text-xs focus:outline-none focus:border-amber-400 leading-relaxed"
              />
            </div>

            <div className="pt-2 border-t border-white/10 space-y-2">
              <label className="flex items-center space-x-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hardening}
                  onChange={e => setHardening(e.target.checked)}
                  className="rounded bg-white/10 border-white/20 text-fuchsia-500 focus:ring-0"
                />
                <span className="text-fuchsia-300 font-medium flex items-center space-x-1">
                  <Lock className="w-3 h-3" />
                  <span>Add Security Hardening (NoNewPrivileges, PrivateTmp, ProtectSystem)</span>
                </span>
              </label>

              <label className="flex items-center space-x-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={enableAtBoot}
                  onChange={e => setEnableAtBoot(e.target.checked)}
                  className="rounded bg-white/10 border-white/20 text-blue-600 focus:ring-0"
                />
                <span className="text-gray-300 font-medium">Enable autostart at boot (systemctl enable)</span>
              </label>

              <label className="flex items-center space-x-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={startImmediately}
                  onChange={e => setStartImmediately(e.target.checked)}
                  className="rounded bg-white/10 border-white/20 text-emerald-600 focus:ring-0"
                />
                <span className="text-gray-300 font-medium">Start service immediately after creation</span>
              </label>
            </div>
          </div>

          {/* Right Preview: Live Monaco Editor + Directive Suggestions */}
          <div className="w-full md:w-1/2 flex-1 md:flex-none min-h-[260px] md:min-h-0 flex flex-col bg-[#0f111a]">
            <div className="bg-[#141624] px-4 py-2 border-b border-white/[0.06] flex items-center justify-between text-xs text-gray-400">
              <span className="font-mono flex items-center space-x-1.5">
                <FileCode className="w-3.5 h-3.5 text-cyan-400" />
                <span className="text-gray-200">Live Systemd Unit (.service)</span>
                {isCustomCode && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                    Custom Edits
                  </span>
                )}
              </span>

              <div className="flex items-center space-x-1.5">
                {isCustomCode && (
                  <button
                    type="button"
                    onClick={handleResyncFromForm}
                    className="px-2 py-0.5 rounded-lg bg-white/5 hover:bg-white/10 text-[10px] text-gray-300 flex items-center space-x-1 border border-white/10 cursor-pointer"
                    title="Discard custom editor additions and re-sync from form"
                  >
                    <Undo2 className="w-2.5 h-2.5" />
                    <span>Sync Form</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleVerifySyntax}
                  disabled={isValidating}
                  className="px-2 py-0.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[10px] text-emerald-300 flex items-center space-x-1 cursor-pointer"
                >
                  <Wand2 className={`w-2.5 h-2.5 ${isValidating ? 'animate-spin' : ''}`} />
                  <span>{isValidating ? 'Checking...' : 'Validate'}</span>
                </button>
              </div>
            </div>

            {/* Quick Colorful Suggestions Chips */}
            <div className="bg-[#121420] px-3 py-1.5 border-b border-white/[0.05] flex items-center space-x-1.5 overflow-x-auto shrink-0 scrollbar-thin">
              <span className="text-[10px] text-amber-300 font-semibold shrink-0 flex items-center gap-1">
                <Zap className="w-3 h-3" />
                <span>Add:</span>
              </span>
              {SYSTEMD_DIRECTIVE_SUGGESTIONS.slice(0, 8).map(s => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleInsertSuggestion(s.section, s.snippet)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-mono border shrink-0 transition-colors cursor-pointer ${s.chipClass}`}
                  title={s.description}
                >
                  + {s.label}
                </button>
              ))}
            </div>

            {validationResult && (
              <div className={`px-3 py-1.5 text-[11px] font-mono border-b shrink-0 flex items-center justify-between ${
                validationResult.ok
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/25'
              }`}>
                <span className="truncate">{validationResult.text}</span>
                <button onClick={() => setValidationResult(null)} className="ml-2 text-gray-400 hover:text-white cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            <div className="flex-1 min-h-[260px] w-full relative">
              <Editor
                height="100%"
                width="100%"
                language="ini"
                theme="vs-dark"
                value={unitCode}
                loading={
                  <div className="w-full h-full flex items-center justify-center text-cyan-300 text-xs font-sans">
                    Initializing unit preview editor...
                  </div>
                }
                onMount={(editor) => {
                  requestAnimationFrame(() => editor.layout());
                  setTimeout(() => editor.layout(), 60);
                }}
                onChange={(val) => {
                  setIsCustomCode(true);
                  setUnitCode(val ?? '');
                }}
                options={{
                  fontSize: 12,
                  fontFamily: "'JetBrains Mono', 'Fira Code', 'Menlo', monospace",
                  minimap: { enabled: false },
                  scrollBeyondLastLine: false,
                  wordWrap: 'on',
                  automaticLayout: true,
                  lineNumbers: 'on',
                  padding: { top: 8, bottom: 8 },
                }}
              />
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="bg-[#121420] border-t border-white/[0.08] px-5 py-3 flex items-center justify-between shrink-0 text-xs">
          <div className="text-gray-400 text-[11px]">
            Unit file will be installed at <code className="text-cyan-300">/etc/systemd/system/</code> with mode <code className="text-emerald-300">0644</code> and auto-reloaded.
          </div>

          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleCreate}
              disabled={isSubmitting || !serviceName.trim() || !execStart.trim()}
              className={`px-5 py-2 rounded-xl bg-gradient-to-r ${activeTemplate.gradientClass} hover:brightness-110 text-white font-semibold shadow-lg transition-all active:scale-95 flex items-center space-x-2 cursor-pointer disabled:opacity-50`}
            >
              {isSubmitting ? (
                <>
                  <RotateCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Installing Service...</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create &amp; Deploy Service</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </PortalModal>
  );
}
