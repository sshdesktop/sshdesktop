import React, { useState, useEffect } from 'react';
import { 
  Rocket, Download, Check, Copy, ExternalLink, Clock, 
  X, ChevronDown, ChevronUp, Shield, Cpu, HardDrive, 
  Sparkles, CheckCircle2, AlertTriangle, Terminal, Monitor, RefreshCw
} from 'lucide-react';
import { PortalModal } from './PortalModal';
import { 
  CURRENT_APP_VERSION, 
  ReleaseManifest, 
  ReleaseAssetInfo, 
  checkForUpdates, 
  snoozeUpdate, 
  skipVersion, 
  detectClientEnvironment 
} from '../lib/update-checker';
import { notifySuccess } from './alert-utils';
import { openExternalUrl } from '../lib/tauri-bridge';

interface SoftwareUpdateModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  manifestOverride?: ReleaseManifest | null;
}

export const SoftwareUpdateModal: React.FC<SoftwareUpdateModalProps> = ({
  isOpen: propIsOpen,
  onClose: propOnClose,
  manifestOverride,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [manifest, setManifest] = useState<ReleaseManifest | null>(manifestOverride || null);
  const [loading, setLoading] = useState(false);
  const [showAllAssets, setShowAllAssets] = useState(false);
  const [copiedSha, setCopiedSha] = useState<string | null>(null);
  const [copiedCommand, setCopiedCommand] = useState(false);

  const env = detectClientEnvironment();

  // Listen for global window open event
  useEffect(() => {
    const handleOpen = (e: any) => {
      if (e.detail?.manifest) {
        setManifest(e.detail.manifest);
      }
      setIsOpen(true);
    };

    window.addEventListener('sshdesktop:open-update-modal', handleOpen);
    return () => window.removeEventListener('sshdesktop:open-update-modal', handleOpen);
  }, []);

  // Sync prop changes
  useEffect(() => {
    if (propIsOpen !== undefined) {
      setIsOpen(propIsOpen);
    }
  }, [propIsOpen]);

  useEffect(() => {
    if (manifestOverride) {
      setManifest(manifestOverride);
    }
  }, [manifestOverride]);

  const handleClose = () => {
    setIsOpen(false);
    if (propOnClose) propOnClose();
  };

  const handleSnooze = () => {
    snoozeUpdate(24);
    notifySuccess('Update notification snoozed for 24 hours', 'Software Update');
    handleClose();
  };

  const handleSkip = () => {
    if (manifest?.version) {
      skipVersion(manifest.version);
      notifySuccess(`Version ${manifest.version} will be skipped`, 'Software Update');
    }
    handleClose();
  };

  const handleCopySha = (sha: string, filename: string) => {
    navigator.clipboard.writeText(sha);
    setCopiedSha(filename);
    setTimeout(() => setCopiedSha(null), 2500);
    notifySuccess('SHA-256 checksum copied to clipboard', 'Integrity Verification');
  };

  const handleOpenUrl = (url: string) => {
    openExternalUrl(url).catch(() => {
      window.open(url, '_blank');
    });
  };

  const handleCopyDockerCommand = () => {
    const v = manifest?.version || 'latest';
    const cmd = `docker pull ghcr.io/sshdesktop/sshdesktop:${v}`;
    navigator.clipboard.writeText(cmd);
    setCopiedCommand(true);
    setTimeout(() => setCopiedCommand(false), 2000);
    notifySuccess('Docker pull command copied', 'Update');
  };

  if (!isOpen) return null;

  const currentVersion = CURRENT_APP_VERSION;
  const latestVersion = manifest?.version || '2.5.0';
  const recommendedAsset = manifest?.recommendedAsset;
  const allAssets = manifest?.assets || [];

  return (
    <PortalModal isOpen={isOpen} onClose={handleClose}>
      <div 
        className="w-full max-w-2xl bg-[#151624]/98 backdrop-blur-2xl border border-white/15 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-gray-200 font-sans"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-r from-blue-600/20 via-purple-600/15 to-transparent border-b border-white/10 flex items-start justify-between shrink-0">
          <div className="flex items-start space-x-3.5">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-blue-600 to-purple-600 flex items-center justify-center text-white shadow-lg shrink-0 mt-0.5">
              <Rocket className="w-5 h-5 animate-bounce" />
            </div>
            <div>
              <div className="flex items-center space-x-2.5">
                <h3 className="font-bold text-base text-white">SSH Desktop Update Available</h3>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center space-x-1">
                  <Sparkles className="w-3 h-3 text-emerald-400" />
                  <span>v{latestVersion}</span>
                </span>
              </div>
              <div className="flex items-center space-x-2 text-xs text-gray-400 mt-1 font-mono">
                <span>Installed: <strong className="text-gray-300">v{currentVersion}</strong></span>
                <span>•</span>
                <span>Latest Release: <strong className="text-emerald-400">v{latestVersion}</strong></span>
                <span>•</span>
                <span>{manifest?.publishedAt ? new Date(manifest.publishedAt).toLocaleDateString() : 'New Release'}</span>
              </div>
            </div>
          </div>

          <button 
            onClick={handleClose}
            className="p-1.5 rounded-xl hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="p-6 space-y-5 overflow-y-auto max-h-[70vh] scrollbar-thin">
          {/* Recommended Download Hero Card */}
          <div className="p-4 rounded-2xl bg-gradient-to-b from-[#1d1f33] to-[#161726] border border-blue-500/30 shadow-lg space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2 text-xs font-semibold text-blue-300">
                <Monitor className="w-4 h-4 text-blue-400" />
                <span className="uppercase tracking-wider">
                  Recommended for your machine ({env.os.toUpperCase()} • {env.arch.toUpperCase()})
                </span>
              </div>
              {recommendedAsset && (
                <span className="text-xs font-mono text-gray-400">
                  {recommendedAsset.sizeLabel}
                </span>
              )}
            </div>

            {env.mode === 'web' ? (
              <div className="space-y-2">
                <p className="text-xs text-gray-300">
                  You are running SSH Desktop in Server/Web Gateway mode. Pull and restart the latest container:
                </p>
                <div className="flex items-center justify-between p-2.5 bg-black/50 border border-white/10 rounded-xl font-mono text-xs text-emerald-400">
                  <code>docker pull ghcr.io/sshdesktop/sshdesktop:{latestVersion}</code>
                  <button
                    onClick={handleCopyDockerCommand}
                    className="ml-2 px-2.5 py-1 bg-white/10 hover:bg-white/20 text-white rounded-lg flex items-center space-x-1 cursor-pointer"
                  >
                    {copiedCommand ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCommand ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            ) : recommendedAsset ? (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-white truncate font-mono">
                    {recommendedAsset.name}
                  </div>
                  <div className="text-[11px] text-gray-400 flex items-center space-x-2 mt-0.5 font-mono">
                    <span className="text-blue-300 uppercase font-semibold">{recommendedAsset.packageType}</span>
                    <span>•</span>
                    <span>{recommendedAsset.sizeLabel}</span>
                    {recommendedAsset.sha256 && (
                      <>
                        <span>•</span>
                        <span className="text-emerald-400 truncate max-w-[140px]" title={recommendedAsset.sha256}>
                          SHA: {recommendedAsset.sha256.slice(0, 10)}...
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center space-x-2 shrink-0">
                  <button
                    onClick={() => handleOpenUrl(recommendedAsset.url)}
                    className="px-5 py-2.5 bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-500 hover:to-blue-400 active:scale-95 text-white font-bold text-xs rounded-xl shadow-lg transition-all flex items-center space-x-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download v{latestVersion} ({recommendedAsset.packageType.toUpperCase()})</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between">
                <span className="text-xs text-gray-300">New release published on GitHub.</span>
                <button
                  onClick={() => handleOpenUrl(manifest?.releaseUrl || 'https://github.com/sshdesktop/sshdesktop/releases/latest')}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl flex items-center space-x-1.5 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open GitHub Release</span>
                </button>
              </div>
            )}
          </div>

          {/* Highlights / Release Notes Card */}
          <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2.5">
            <div className="flex items-center space-x-2 text-xs font-semibold text-purple-300">
              <Sparkles className="w-4 h-4 text-purple-400" />
              <span>What's New in v{latestVersion}</span>
            </div>

            <ul className="space-y-1.5 text-xs text-gray-300 leading-relaxed">
              {(manifest?.highlights && manifest.highlights.length > 0) ? (
                manifest.highlights.map((h, idx) => (
                  <li key={idx} className="flex items-start space-x-2">
                    <span className="text-purple-400 font-bold shrink-0">•</span>
                    <span>{h}</span>
                  </li>
                ))
              ) : (
                <>
                  <li className="flex items-start space-x-2">
                    <span className="text-purple-400 font-bold">•</span>
                    <span>Interactive Administrator Sudo elevation prompt with OS keyring caching</span>
                  </li>
                  <li className="flex items-start space-x-2">
                    <span className="text-purple-400 font-bold">•</span>
                    <span>Full-fidelity Terminal Session Recording Player with scrubbing & frame stepping</span>
                  </li>
                  <li className="flex items-start space-x-2">
                    <span className="text-purple-400 font-bold">•</span>
                    <span>Enterprise User Activity Logs with brute-force threat IP ranking</span>
                  </li>
                </>
              )}
            </ul>

            <div className="pt-1 flex justify-end">
              <button
                onClick={() => handleOpenUrl(manifest?.releaseUrl || 'https://github.com/sshdesktop/sshdesktop/releases/latest')}
                className="text-[11px] text-blue-400 hover:text-blue-300 flex items-center space-x-1 cursor-pointer font-medium"
              >
                <span>Read Full Changelog on GitHub</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Expandable Drawer: All 14 Release Assets & SHA-256 Checksums */}
          <div className="rounded-2xl border border-white/10 bg-[#12131d] overflow-hidden">
            <button
              onClick={() => setShowAllAssets(!showAllAssets)}
              className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-gray-300 hover:text-white transition-colors cursor-pointer"
            >
              <div className="flex items-center space-x-2">
                <Shield className="w-4 h-4 text-emerald-400" />
                <span>All 14 Release Packages & Cryptographic Checksums ({allAssets.length})</span>
              </div>
              <div className="flex items-center space-x-1 text-gray-400">
                <span className="text-[11px] font-normal">{showAllAssets ? 'Hide Assets' : 'Show All Packages'}</span>
                {showAllAssets ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </div>
            </button>

            {showAllAssets && (
              <div className="px-4 pb-4 border-t border-white/[0.08] divide-y divide-white/[0.04]">
                <div className="py-2 text-[11px] text-gray-400">
                  Verified binary packages for Windows, macOS, Linux Desktop, and Linux Server:
                </div>
                {allAssets.map((asset, idx) => {
                  const isCurrentOs = asset.os === env.os && asset.arch === env.arch;
                  return (
                    <div key={idx} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center space-x-2">
                          <span className="font-mono text-white text-xs truncate font-medium">
                            {asset.name}
                          </span>
                          {isCurrentOs && (
                            <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-blue-500/20 text-blue-300 border border-blue-500/30 uppercase font-bold">
                              Your OS
                            </span>
                          )}
                        </div>
                        <div className="flex items-center space-x-2 text-[10px] text-gray-400 font-mono mt-0.5">
                          <span className="uppercase text-gray-300">{asset.os} ({asset.arch})</span>
                          <span>•</span>
                          <span>{asset.packageType.toUpperCase()}</span>
                          <span>•</span>
                          <span>{asset.sizeLabel}</span>
                        </div>
                        {asset.sha256 && (
                          <div className="flex items-center space-x-2 mt-1 font-mono text-[10px] text-gray-400 bg-black/40 px-2 py-0.5 rounded border border-white/5">
                            <span className="text-gray-500">SHA256:</span>
                            <span className="truncate text-emerald-400/90">{asset.sha256}</span>
                            <button
                              onClick={() => handleCopySha(asset.sha256!, asset.name)}
                              className="text-gray-400 hover:text-white shrink-0 ml-1 cursor-pointer"
                              title="Copy SHA-256 hash"
                            >
                              {copiedSha === asset.name ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="shrink-0 flex items-center space-x-1.5">
                        <button
                          onClick={() => handleOpenUrl(asset.url)}
                          className="px-3 py-1 bg-white/5 hover:bg-white/10 text-gray-200 hover:text-white rounded-xl text-xs font-semibold border border-white/10 flex items-center space-x-1 cursor-pointer active:scale-95 transition-all"
                        >
                          <Download className="w-3.5 h-3.5 text-blue-400" />
                          <span>Get</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-[#12131d] border-t border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-3">
            <button
              onClick={handleSnooze}
              className="px-3.5 py-1.5 bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white rounded-xl text-xs font-semibold border border-white/10 flex items-center space-x-1.5 cursor-pointer transition-all active:scale-95"
            >
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              <span>Remind Me Tomorrow</span>
            </button>

            <button
              onClick={handleSkip}
              className="text-xs text-gray-400 hover:text-gray-200 cursor-pointer font-medium transition-colors"
            >
              Skip this version
            </button>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={handleClose}
              className="px-4 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-gray-300 hover:text-white border border-white/10 cursor-pointer transition-all"
            >
              Close
            </button>

            {recommendedAsset && env.mode !== 'web' && (
              <button
                onClick={() => handleOpenUrl(recommendedAsset.url)}
                className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 text-xs font-bold text-white shadow-md transition-all flex items-center space-x-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download v{latestVersion}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </PortalModal>
  );
};

export default SoftwareUpdateModal;
