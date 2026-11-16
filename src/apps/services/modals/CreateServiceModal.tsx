import React, { useState, useEffect } from 'react';
import Editor from '@monaco-editor/react';
import { 
  Server, Plus, X, FileCode, Check, RotateCw, Play, Sparkles, 
  Terminal, AlertTriangle, CheckCircle2, ShieldAlert, Cpu, 
  Container, Zap, Settings, ArrowRight
} from 'lucide-react';
import { sshExec } from '../../../lib/tauri-bridge';
import { 
  SERVICE_TEMPLATES, 
  ServiceTemplateType, 
  isValidServiceName, 
  normalizeServiceName,
  buildCreateServiceCommand 
} from '../service-utils';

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
  const [templateType, setTemplateType] = useState<ServiceTemplateType>('node');
  const [serviceName, setServiceName] = useState('');
  const [description, setDescription] = useState('');
  const [user, setUser] = useState('www-data');
  const [workingDir, setWorkingDir] = useState('/var/www/my-app');
  const [execStart, setExecStart] = useState('/usr/bin/node server.js');
  const [restartPolicy, setRestartPolicy] = useState<'always' | 'on-failure' | 'no'>('always');
  const [envVars, setEnvVars] = useState('NODE_ENV=production\nPORT=3000');
  const [enableAtBoot, setEnableAtBoot] = useState(true);
  const [startImmediately, setStartImmediately] = useState(true);

  // Custom editor code
  const [unitCode, setUnitCode] = useState('');
  const [activeTab, setActiveTab] = useState<'builder' | 'editor'>('builder');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Update defaults when template changes
  useEffect(() => {
    const tmpl = SERVICE_TEMPLATES[templateType];
    setUser(tmpl.defaultUser);
    setWorkingDir(tmpl.defaultWorkingDir);
    setExecStart(tmpl.defaultExecStart);
    setRestartPolicy(tmpl.restartPolicy);
    if (templateType === 'python') {
      setEnvVars('PYTHONUNBUFFERED=1\nENVIRONMENT=production');
    } else if (templateType === 'node') {
      setEnvVars('NODE_ENV=production\nPORT=3000');
    } else if (templateType === 'binary') {
      setEnvVars('GIN_MODE=release');
    } else {
      setEnvVars('');
    }
  }, [templateType]);

  // Sync unitCode whenever builder inputs change
  useEffect(() => {
    const tmpl = SERVICE_TEMPLATES[templateType];
    const generated = tmpl.generateUnitContent({
      serviceName: serviceName || 'my-app.service',
      description: description || `${serviceName || 'my-app'} service`,
      user,
      workingDir,
      execStart,
      restartPolicy,
      envVars,
    });
    setUnitCode(generated);
  }, [templateType, serviceName, description, user, workingDir, execStart, restartPolicy, envVars]);

  if (!isOpen) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanName = normalizeServiceName(serviceName);
    if (!isValidServiceName(cleanName)) {
      setErrorMessage('Invalid service unit name. Use letters, numbers, hyphens, and underscores (e.g., my-api.service).');
      return;
    }

    setIsSubmitting(true);
    try {
      const cmd = buildCreateServiceCommand({
        serviceName: cleanName,
        unitContent: unitCode,
        enable: enableAtBoot,
        start: startImmediately,
      });

      const res = await sshExec(activeConnId, cmd);
      if (res.exit_code !== 0) {
        throw new Error(res.stderr || res.stdout || `Failed to create service unit (exit code ${res.exit_code})`);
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
    <div 
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 font-sans animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div 
        className="bg-[#181a28] border border-white/20 rounded-3xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-[#cdd6f4]"
        onClick={e => e.stopPropagation()}
      >
        {/* Title Bar */}
        <div className="bg-[#121420] border-b border-white/[0.08] px-5 py-3.5 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-2xl bg-blue-500/20 border border-blue-500/40 flex items-center justify-center text-blue-400 shadow-md">
              <Plus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-sm text-white flex items-center space-x-2">
                <span>Create Systemd Service Unit</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-mono">
                  Enterprise
                </span>
              </h2>
              <p className="text-xs text-gray-400">Generate, configure, and install a managed service into /etc/systemd/system</p>
            </div>
          </div>

          <button 
            onClick={onClose} 
            className="p-1.5 hover:bg-white/10 rounded-xl text-gray-400 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Template Selector Bar */}
        <div className="bg-[#141624] border-b border-white/[0.06] px-5 py-2.5 flex items-center space-x-2 overflow-x-auto shrink-0 scrollbar-thin">
          <span className="text-xs font-semibold text-gray-400 mr-1 shrink-0 flex items-center space-x-1">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Template:</span>
          </span>
          {(Object.keys(SERVICE_TEMPLATES) as ServiceTemplateType[]).map((tKey) => {
            const tmpl = SERVICE_TEMPLATES[tKey];
            const isSelected = templateType === tKey;
            return (
              <button
                key={tKey}
                type="button"
                onClick={() => setTemplateType(tKey)}
                className={`px-3 py-1 rounded-xl text-xs font-medium shrink-0 transition-all flex items-center space-x-1.5 border ${
                  isSelected
                    ? 'bg-blue-600 text-white border-blue-500 shadow-sm font-semibold'
                    : 'bg-white/5 border-white/10 text-gray-400 hover:text-white hover:bg-white/10'
                }`}
              >
                <span>{tmpl.label}</span>
              </button>
            );
          })}
        </div>

        {/* Main Body */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Left Form: Builder Inputs */}
          <div className="w-full md:w-1/2 p-5 overflow-y-auto space-y-3.5 border-b md:border-b-0 md:border-r border-white/[0.08] scrollbar-thin text-xs">
            {errorMessage && (
              <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 flex items-start space-x-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{errorMessage}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">
                Service Unit Name <span className="text-rose-400">*</span>
              </label>
              <div className="flex items-center space-x-2">
                <input
                  type="text"
                  required
                  placeholder="e.g. backend-api or web-worker"
                  value={serviceName}
                  onChange={e => setServiceName(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white font-mono text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                <span className="text-gray-400 font-mono text-xs">.service</span>
              </div>
              <p className="text-[11px] text-gray-500 mt-0.5">Target: /etc/systemd/system/{normalizeServiceName(serviceName || 'service')}</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">Description</label>
              <input
                type="text"
                placeholder="e.g. Production Node.js GraphQL API Server"
                value={description}
                onChange={e => setDescription(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">Run as User</label>
                <input
                  type="text"
                  value={user}
                  onChange={e => setUser(e.target.value)}
                  placeholder="e.g. www-data or root"
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white font-mono text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">Restart Policy</label>
                <select
                  value={restartPolicy}
                  onChange={e => setRestartPolicy(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl bg-[#11111b] border border-white/10 text-white text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                >
                  <option value="always">always (Automated Recovery)</option>
                  <option value="on-failure">on-failure (Crash Only)</option>
                  <option value="no">no (Single Run)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">Working Directory</label>
              <input
                type="text"
                value={workingDir}
                onChange={e => setWorkingDir(e.target.value)}
                placeholder="e.g. /var/www/my-app"
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white font-mono text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">
                ExecStart (Command) <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                required
                value={execStart}
                onChange={e => setExecStart(e.target.value)}
                placeholder="e.g. /usr/bin/node index.js"
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white font-mono text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">
                Environment Variables (1 per line)
              </label>
              <textarea
                rows={3}
                value={envVars}
                onChange={e => setEnvVars(e.target.value)}
                placeholder="KEY=VALUE"
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white font-mono text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 leading-relaxed"
              />
            </div>

            <div className="pt-2 border-t border-white/10 space-y-2">
              <label className="flex items-center space-x-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={enableAtBoot}
                  onChange={e => setEnableAtBoot(e.target.checked)}
                  className="rounded bg-white/10 border-white/20 text-blue-600 focus:ring-0"
                />
                <span className="text-gray-300 font-medium">Enable at boot (systemctl enable)</span>
              </label>

              <label className="flex items-center space-x-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={startImmediately}
                  onChange={e => setStartImmediately(e.target.checked)}
                  className="rounded bg-white/10 border-white/20 text-blue-600 focus:ring-0"
                />
                <span className="text-gray-300 font-medium">Start service immediately after creation</span>
              </label>
            </div>
          </div>

          {/* Right Preview: Live Monaco Editor */}
          <div className="w-full md:w-1/2 flex flex-col bg-[#0f111a]">
            <div className="bg-[#141624] px-4 py-2 border-b border-white/[0.06] flex items-center justify-between text-xs text-gray-400">
              <span className="font-mono flex items-center space-x-1.5">
                <FileCode className="w-3.5 h-3.5 text-blue-400" />
                <span>Live Systemd Unit Preview (.service)</span>
              </span>
              <span className="text-[11px] text-gray-500 font-mono">Editable</span>
            </div>

            <div className="flex-1 min-h-[220px]">
              <Editor
                height="100%"
                language="ini"
                theme="vs-dark"
                value={unitCode}
                onChange={(val) => setUnitCode(val || '')}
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
            Created unit files are placed in <code className="text-gray-200">/etc/systemd/system/</code> with <code className="text-gray-200">644</code> permissions.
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
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-medium shadow-lg transition-all active:scale-95 flex items-center space-x-2 cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <RotateCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Installing Service...</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Service Unit</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
