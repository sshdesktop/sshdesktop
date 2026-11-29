import React, { useState, useEffect } from 'react';
import { 
  X, Zap, AlertTriangle, ShieldAlert, CheckCircle2, 
  Trash2, Terminal, Info, AlertCircle, ShieldCheck 
} from 'lucide-react';
import { networkKillPort } from '../../../lib/tauri-bridge';
import { useConnectionStore } from '../../../lib/store';
import { evaluatePortKillRisk, validatePortNumber } from '../network-utils';
import PortalModal from '../../../components/PortalModal';

interface KillPortModalProps {
  initialPort?: number;
  initialProtocol?: string;
  initialProcess?: string;
  initialPid?: number;
  connId: string;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}

export default function KillPortModal({
  initialPort,
  initialProtocol = 'TCP',
  initialProcess = '',
  initialPid = 0,
  connId,
  onClose,
  onSuccess,
}: KillPortModalProps) {
  const [port, setPort] = useState<string>(initialPort ? String(initialPort) : '');
  const [protocol, setProtocol] = useState<'TCP' | 'UDP'>(
    initialProtocol.toUpperCase().includes('UDP') ? 'UDP' : 'TCP'
  );
  const [signal, setSignal] = useState<'KILL' | 'TERM'>('KILL');
  const [pid, setPid] = useState<string>(initialPid && initialPid > 0 ? String(initialPid) : '');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [dangerAcknowledged, setDangerAcknowledged] = useState<boolean>(false);

  // Detect active SSH port dynamically from connection store
  const connections = useConnectionStore(s => s.connections);
  const currentConn = connections.find(c => c.id === connId);
  const activeSshPort = currentConn?.port ? Number(currentConn.port) : 22;

  const portNum = parseInt(port, 10);
  const isPrivilegedPort = !isNaN(portNum) && portNum > 0 && portNum < 1024;
  const risk = !isNaN(portNum) ? evaluatePortKillRisk(portNum, protocol, activeSshPort) : { atRisk: false, isSsh: false };

  // Reset danger acknowledgment when port changes
  useEffect(() => {
    setDangerAcknowledged(false);
  }, [port, protocol]);

  // Keyboard shortcut: Escape to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const portValidation = validatePortNumber(port);
    if (!portValidation.valid) {
      setError(portValidation.error || 'Please enter a valid port number between 1 and 65535.');
      return;
    }

    if (risk.isSsh && !dangerAcknowledged) {
      setError(`Critical safety lock: You must acknowledge the disconnection risk before killing active SSH port :${portNum}.`);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const pidNum = pid.trim() ? parseInt(pid.trim(), 10) : undefined;
      const res = await networkKillPort(
        connId,
        portNum,
        protocol.toLowerCase(),
        pidNum && !isNaN(pidNum) && pidNum > 0 ? pidNum : undefined,
        signal
      );

      onSuccess(res || `Port :${portNum} (${protocol}) terminated successfully.`);
      onClose();
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <PortalModal isOpen={true} onClose={onClose} backdropClassName="bg-black/75 backdrop-blur-md">
      <div className="bg-[#181825]/95 border border-white/20 rounded-3xl max-w-md w-full shadow-2xl p-6 space-y-4 text-gray-200">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-white">Kill Port / Terminate Socket</h3>
              <p className="text-xs text-gray-400 font-mono">
                Force terminate processes binding port
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="p-3 bg-rose-500/20 border border-rose-500/40 rounded-2xl text-xs text-rose-300 flex items-start space-x-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span className="break-all">{error}</span>
          </div>
        )}

        {/* Dynamic Risk Warning Banner */}
        {risk.isSsh ? (
          <div className="p-3.5 bg-rose-500/20 border border-rose-500/50 rounded-2xl text-xs text-rose-200 space-y-2">
            <div className="flex items-start space-x-2 font-bold text-rose-300">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>CRITICAL: Active SSH Management Port (:{portNum})</span>
            </div>
            <p className="text-[11px] text-rose-200/90 leading-relaxed">
              This port matches your current SSH session port. Terminating processes binding this port may immediately disconnect your session and prevent remote reconnects.
            </p>
            <label className="flex items-center space-x-2.5 pt-1 text-xs cursor-pointer select-none">
              <input
                type="checkbox"
                checked={dangerAcknowledged}
                onChange={e => setDangerAcknowledged(e.target.checked)}
                className="rounded border-rose-400/60 bg-black/40 text-rose-600 focus:ring-rose-500 w-4 h-4"
              />
              <span className="font-semibold text-rose-100">
                I understand the risk and want to terminate port :{portNum}
              </span>
            </label>
          </div>
        ) : risk.warning ? (
          <div className="p-3 bg-amber-500/15 border border-amber-500/30 rounded-2xl text-xs text-amber-200 flex items-start space-x-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <b className="block">Network Infrastructure Port</b>
              <span>{risk.warning}</span>
            </div>
          </div>
        ) : isPrivilegedPort ? (
          <div className="p-3 rounded-2xl text-xs flex items-start space-x-2 border bg-blue-500/15 border-blue-500/30 text-blue-200">
            <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
            <div>
              <b className="block">Privileged System Port (&lt;1024)</b>
              <span>This port is typically bound by root/system daemons. Elevated sudo permissions will be utilized.</span>
            </div>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {/* Target Port & Protocol */}
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2 space-y-1">
              <label className="font-medium text-gray-300 block">Port Number</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 font-mono">:</span>
                <input
                  type="number"
                  min="1"
                  max="65535"
                  required
                  autoFocus
                  value={port}
                  onChange={e => setPort(e.target.value)}
                  placeholder="e.g. 8080, 3000, 5000"
                  className="w-full pl-6 pr-3 py-2 rounded-xl bg-black/40 border border-white/10 focus:border-rose-500 focus:outline-none text-white font-mono"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-medium text-gray-300 block">Protocol</label>
              <div className="flex bg-black/40 p-0.5 rounded-xl border border-white/10">
                <button
                  type="button"
                  onClick={() => setProtocol('TCP')}
                  className={`flex-1 py-1.5 rounded-lg font-mono font-bold transition-all ${
                    protocol === 'TCP' ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-400 hover:text-white'
                  }`}
                >
                  TCP
                </button>
                <button
                  type="button"
                  onClick={() => setProtocol('UDP')}
                  className={`flex-1 py-1.5 rounded-lg font-mono font-bold transition-all ${
                    protocol === 'UDP' ? 'bg-purple-600 text-white shadow-sm' : 'text-gray-400 hover:text-white'
                  }`}
                >
                  UDP
                </button>
              </div>
            </div>
          </div>

          {/* Process info if known */}
          {initialProcess && (
            <div className="p-3 bg-white/[0.03] border border-white/10 rounded-2xl flex items-center justify-between font-mono text-xs">
              <div>
                <span className="text-[10px] text-gray-500 uppercase block font-sans">Detected Process</span>
                <span className="text-emerald-400 font-bold">{initialProcess}</span>
              </div>
              <div className="text-right">
                <span className="text-[10px] text-gray-500 uppercase block font-sans">Process ID (PID)</span>
                <span className="text-white font-bold">{initialPid || 'Unknown'}</span>
              </div>
            </div>
          )}

          {/* Optional PID */}
          <div className="space-y-1">
            <label className="text-[11px] text-gray-400 block">
              Process PID (Optional - leaves empty to auto-detect and kill socket):
            </label>
            <input
              type="number"
              value={pid}
              onChange={e => setPid(e.target.value)}
              placeholder="e.g. 14205 (optional)"
              className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 focus:border-rose-500 focus:outline-none text-white font-mono placeholder-gray-600"
            />
          </div>

          {/* Signal Selection */}
          <div className="space-y-1.5">
            <label className="font-medium text-gray-300 block">Termination Signal</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSignal('KILL')}
                className={`py-2 px-3 rounded-xl border text-left transition-all ${
                  signal === 'KILL'
                    ? 'bg-rose-500/20 border-rose-500 text-rose-300 shadow-sm'
                    : 'bg-white/5 border-white/10 text-gray-300 hover:bg-white/10'
                }`}
              >
                <div className="font-bold flex items-center space-x-1.5">
                  <Zap className="w-3.5 h-3.5 text-rose-400" />
                  <span>SIGKILL (-9)</span>
                </div>
                <div className="text-[10px] text-gray-400 font-sans mt-0.5">
                  Immediate force terminate
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSignal('TERM')}
                className={`py-2 px-3 rounded-xl border text-left transition-all ${
                  signal === 'TERM'
                    ? 'bg-amber-500/20 border-amber-500 text-amber-300 shadow-sm'
                    : 'bg-white/5 border-white/10 text-gray-300 hover:bg-white/10'
                }`}
              >
                <div className="font-bold flex items-center space-x-1.5">
                  <Terminal className="w-3.5 h-3.5 text-amber-400" />
                  <span>SIGTERM (-15)</span>
                </div>
                <div className="text-[10px] text-gray-400 font-sans mt-0.5">
                  Graceful shutdown request
                </div>
              </button>
            </div>
          </div>

          {/* Technical Info Banner */}
          <div className="p-3 bg-white/[0.02] border border-white/5 rounded-2xl flex items-start space-x-2 text-[11px] text-gray-400 font-sans">
            <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
            <span>
              SSH Desktop executes elevated <code className="font-mono text-white">kill</code> and <code className="font-mono text-white">fuser -k</code> across the socket to guarantee the port is released.
            </span>
          </div>

          {/* Footer Controls */}
          <div className="flex items-center justify-end space-x-2 pt-3 border-t border-white/10">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-gray-300 font-medium transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || !port.trim() || (risk.isSsh && !dangerAcknowledged)}
              className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold shadow-md active:scale-95 transition-all flex items-center space-x-1.5"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>{loading ? 'Killing Port...' : `Kill Port :${port || '...'}`}</span>
            </button>
          </div>
        </form>
      </div>
    </PortalModal>
  );
}