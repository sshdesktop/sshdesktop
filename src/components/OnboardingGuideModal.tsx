import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { 
  Server, Terminal, Shield, Key, Folder, ExternalLink, 
  ChevronRight, ChevronLeft, Check, Sparkles, Activity, 
  FileCode, Globe, X, Zap, ShieldCheck, CheckCircle2, 
  Layers, Network, Monitor, Laptop, HelpCircle
} from 'lucide-react';
import SshDesktopLogo from './SshDesktopLogo';
import { AppleMenuIcon } from './AppleMenuIcon';

interface OnboardingGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenAddServer?: () => void;
  onOpenImportConfig?: () => void;
}

export default function OnboardingGuideModal({
  isOpen,
  onClose,
  onOpenAddServer,
  onOpenImportConfig,
}: OnboardingGuideModalProps) {
  const [currentStep, setCurrentStep] = useState(0);
  const [dontShowAgain, setDontShowAgain] = useState(true);

  const totalSteps = 5;

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleFinish();
      } else if (e.key === 'ArrowRight') {
        if (currentStep < totalSteps - 1) {
          setCurrentStep(s => s + 1);
        } else {
          handleFinish();
        }
      } else if (e.key === 'ArrowLeft') {
        if (currentStep > 0) {
          setCurrentStep(s => s - 1);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, currentStep]);

  if (!isOpen) return null;

  const handleFinish = () => {
    if (dontShowAgain) {
      localStorage.setItem('sshdesktop_onboarding_completed', 'true');
    }
    onClose();
  };

  const handleOpenWebsite = () => {
    window.open('https://sshdesktop.com', '_blank', 'noopener,noreferrer');
  };

  const progressPercent = Math.round(((currentStep + 1) / totalSteps) * 100);

  const modalContent = (
    <div
      onClick={handleFinish}
      className="fixed inset-0 z-[9999999] flex items-center justify-center p-4 sm:p-6 bg-black/75 backdrop-blur-md animate-in fade-in duration-200 select-none font-sans overflow-y-auto"
    >
      <div 
        className="bg-[#141628]/95 backdrop-blur-2xl border border-white/20 rounded-3xl w-full max-w-2xl shadow-[0_25px_80px_rgba(0,0,0,0.8)] overflow-hidden flex flex-col text-white max-h-[90vh] my-auto"
        onClick={e => e.stopPropagation()}
      >
        {/* Modal Top Bar */}
        <div className="px-6 py-3.5 border-b border-white/10 flex items-center justify-between bg-black/30">
          <div className="flex items-center space-x-2.5">
            <div className="w-6 h-6 rounded-lg bg-blue-600/30 border border-blue-400/30 flex items-center justify-center p-0.5">
              <SshDesktopLogo className="w-full h-full" />
            </div>
            <div className="flex items-center space-x-2">
              <span className="font-bold text-xs tracking-tight text-white">SSH Desktop Tour</span>
              <span className="text-[10px] bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded-full font-mono border border-blue-400/20">
                Step {currentStep + 1} of {totalSteps}
              </span>
            </div>
          </div>

          <div className="flex items-center space-x-3">
            <button
              type="button"
              onClick={handleOpenWebsite}
              className="hidden sm:flex items-center space-x-1.5 text-[11px] text-blue-400 hover:text-blue-300 font-mono transition-colors"
              title="Open Official Website"
            >
              <span>sshdesktop.com</span>
              <ExternalLink className="w-3 h-3" />
            </button>

            <button
              type="button"
              onClick={handleFinish}
              className="p-1 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition-colors"
              title="Close guide"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Dynamic Progress Bar */}
        <div className="w-full h-1 bg-white/5 relative">
          <div 
            className="h-full bg-gradient-to-r from-blue-600 via-indigo-500 to-purple-500 transition-all duration-300 ease-out shadow-[0_0_10px_rgba(99,102,241,0.5)]"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {/* Modal Content Body */}
        <div className="px-6 py-6 overflow-y-auto flex-1 space-y-5 scrollbar-thin scrollbar-thumb-white/10">
          {/* SLIDE 1: Welcome & The Core Concept */}
          {currentStep === 0 && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className="flex items-start space-x-4">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-purple-600 p-0.5 shadow-xl shrink-0 flex items-center justify-center">
                  <div className="w-full h-full rounded-2xl bg-[#181a2e] flex items-center justify-center p-2">
                    <SshDesktopLogo className="w-full h-full" />
                  </div>
                </div>
                <div>
                  <h2 className="text-xl font-extrabold text-white tracking-tight">
                    Welcome to SSH Desktop
                  </h2>
                  <p className="text-xs text-white/70 mt-1">
                    The Next-Generation GUI Workspace for Remote Linux & Cloud Infrastructure
                  </p>
                </div>
              </div>

              {/* Official Website Banner */}
              <div 
                onClick={handleOpenWebsite}
                className="cursor-pointer bg-gradient-to-r from-blue-900/40 via-indigo-900/40 to-purple-900/40 border border-blue-500/30 hover:border-blue-400/60 rounded-2xl p-3 flex items-center justify-between transition-all group"
              >
                <div className="flex items-center space-x-2.5">
                  <div className="w-7 h-7 rounded-xl bg-blue-500/20 flex items-center justify-center text-blue-400">
                    <Globe className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white flex items-center space-x-1.5">
                      <span>Official Website & Documentation</span>
                      <ExternalLink className="w-3 h-3 text-blue-400 group-hover:translate-x-0.5 transition-transform" />
                    </div>
                    <div className="text-[11px] text-blue-300/80 font-mono">
                      https://sshdesktop.com
                    </div>
                  </div>
                </div>
                <span className="text-[10px] bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded-full border border-blue-400/30">
                  Visit Docs →
                </span>
              </div>

              {/* Core Concept Breakdown */}
              <div className="bg-black/30 border border-white/10 rounded-2xl p-4 space-y-3">
                <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center space-x-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>The Core Concept: 100% Agentless SSH2</span>
                </h3>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="bg-white/5 rounded-xl p-3 space-y-1 border border-white/5">
                    <div className="font-semibold text-rose-300 flex items-center space-x-1.5">
                      <X className="w-3.5 h-3.5 text-rose-400" />
                      <span>Traditional VNC / RDP</span>
                    </div>
                    <p className="text-[11px] text-white/60 leading-relaxed">
                      Requires installing heavy daemons, desktop environments (X11/Wayland), and open insecure display ports on remote servers.
                    </p>
                  </div>

                  <div className="bg-blue-600/10 rounded-xl p-3 space-y-1 border border-blue-500/20">
                    <div className="font-semibold text-blue-300 flex items-center space-x-1.5">
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span>SSH Desktop Agentless</span>
                    </div>
                    <p className="text-[11px] text-white/70 leading-relaxed">
                      Zero server software required. Connects over standard SSH2 (Port 22) and streams a full macOS desktop locally on your screen.
                    </p>
                  </div>
                </div>

                <div className="pt-1 text-[11px] text-white/60 leading-relaxed">
                  SSH Desktop translates remote Linux streams, SFTP filesystem channels, and OpenSSH commands into interactive Finder, Monaco Code Editor, Activity Monitor, and Terminal applications.
                </div>
              </div>
            </div>
          )}

          {/* SLIDE 2: How Server Connection Works */}
          {currentStep === 1 && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className="flex items-start space-x-3.5">
                <div className="w-11 h-11 rounded-2xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-blue-400 shrink-0">
                  <Zap className="w-6 h-6 fill-current" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white tracking-tight">
                    How Server Connection Works
                  </h2>
                  <p className="text-xs text-white/70 mt-0.5">
                    Everything you need to connect to Linux, AWS, VPS, or cloud instances
                  </p>
                </div>
              </div>

              {/* What You Need Checklist */}
              <div className="bg-black/30 border border-white/10 rounded-2xl p-4 space-y-3">
                <span className="text-[11px] font-bold text-white/60 uppercase tracking-wider block">
                  The 4 Essential Connection Parameters
                </span>

                <div className="space-y-2 text-xs">
                  <div className="flex items-start space-x-2.5">
                    <span className="w-5 h-5 rounded-full bg-blue-500/20 text-blue-400 font-mono text-[10px] flex items-center justify-center shrink-0 mt-0.5 font-bold">1</span>
                    <div>
                      <span className="font-semibold text-white">Host IP or Domain Name</span>
                      <p className="text-[11px] text-white/60 font-mono">e.g. 192.168.1.100 or vps.yourcloud.com</p>
                    </div>
                  </div>

                  <div className="flex items-start space-x-2.5">
                    <span className="w-5 h-5 rounded-full bg-blue-500/20 text-blue-400 font-mono text-[10px] flex items-center justify-center shrink-0 mt-0.5 font-bold">2</span>
                    <div>
                      <span className="font-semibold text-white">SSH Port</span>
                      <p className="text-[11px] text-white/60">Standard OpenSSH port 22 (or custom port like 2222)</p>
                    </div>
                  </div>

                  <div className="flex items-start space-x-2.5">
                    <span className="w-5 h-5 rounded-full bg-blue-500/20 text-blue-400 font-mono text-[10px] flex items-center justify-center shrink-0 mt-0.5 font-bold">3</span>
                    <div>
                      <span className="font-semibold text-white">Linux Username</span>
                      <p className="text-[11px] text-white/60">root, ubuntu, debian, ec2-user, or any remote Linux user account</p>
                    </div>
                  </div>

                  <div className="flex items-start space-x-2.5">
                    <span className="w-5 h-5 rounded-full bg-blue-500/20 text-blue-400 font-mono text-[10px] flex items-center justify-center shrink-0 mt-0.5 font-bold">4</span>
                    <div>
                      <span className="font-semibold text-white">Authentication (Password or SSH Key)</span>
                      <p className="text-[11px] text-white/60">Connect using standard password or select your private key (.pem, id_ed25519, id_rsa)</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Feature Highlights */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="bg-white/5 rounded-xl p-3 border border-white/5">
                  <div className="font-bold text-emerald-400 flex items-center space-x-1.5 mb-1">
                    <Activity className="w-3.5 h-3.5" />
                    <span>Pre-Flight Port 22 Probe</span>
                  </div>
                  <p className="text-[11px] text-white/60 leading-relaxed">
                    Test ping latency and verify port 22 is reachable with 1 click before launching sessions.
                  </p>
                </div>

                <div className="bg-white/5 rounded-xl p-3 border border-white/5">
                  <div className="font-bold text-purple-400 flex items-center space-x-1.5 mb-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Bastion (ProxyJump) Routing</span>
                  </div>
                  <p className="text-[11px] text-white/60 leading-relaxed">
                    Access private VPCs and backend nodes securely through intermediate jump hosts.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* SLIDE 3: Connection Handshake & Multi-Server Sessions */}
          {currentStep === 2 && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className="flex items-start space-x-3.5">
                <div className="w-11 h-11 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-400 shrink-0">
                  <Layers className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white tracking-tight">
                    Handshake & Multi-Server Sessions
                  </h2>
                  <p className="text-xs text-white/70 mt-0.5">
                    What happens when you connect & how to manage multiple servers
                  </p>
                </div>
              </div>

              {/* Handshake Lifecycle Flow */}
              <div className="bg-black/30 border border-white/10 rounded-2xl p-4 space-y-2.5 text-xs">
                <span className="text-[11px] font-bold text-white/60 uppercase tracking-wider block">
                  The Connection Handshake Lifecycle
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center">
                  <div className="bg-white/5 rounded-xl p-2.5 border border-white/5 space-y-1">
                    <div className="w-7 h-7 rounded-lg bg-blue-500/20 text-blue-400 mx-auto flex items-center justify-center">
                      <Key className="w-3.5 h-3.5" />
                    </div>
                    <div className="font-bold text-white text-[11px]">1. Cryptographic Handshake</div>
                    <p className="text-[10px] text-white/60">Curve25519-SHA256 encrypted channel</p>
                  </div>

                  <div className="bg-white/5 rounded-xl p-2.5 border border-white/5 space-y-1">
                    <div className="w-7 h-7 rounded-lg bg-emerald-500/20 text-emerald-400 mx-auto flex items-center justify-center">
                      <Shield className="w-3.5 h-3.5" />
                    </div>
                    <div className="font-bold text-white text-[11px]">2. Host Identity Check</div>
                    <p className="text-[10px] text-white/60">Probes ~/.ssh/known_hosts fingerprint</p>
                  </div>

                  <div className="bg-white/5 rounded-xl p-2.5 border border-white/5 space-y-1">
                    <div className="w-7 h-7 rounded-lg bg-purple-500/20 text-purple-400 mx-auto flex items-center justify-center">
                      <Monitor className="w-3.5 h-3.5" />
                    </div>
                    <div className="font-bold text-white text-[11px]">3. Workspace Boot</div>
                    <p className="text-[10px] text-white/60">Spawns macOS desktop mapped to host</p>
                  </div>
                </div>
              </div>

              {/* Multi-Server Orchestration */}
              <div className="bg-white/5 border border-white/10 rounded-2xl p-3.5 space-y-2 text-xs">
                <div className="font-bold text-amber-400 flex items-center space-x-1.5">
                  <Network className="w-4 h-4" />
                  <span>Simultaneous Multi-Server Switching</span>
                </div>
                <p className="text-[11px] text-white/70 leading-relaxed">
                  You can connect to multiple Linux servers simultaneously (e.g. Production API, Database Cluster, Worker Node).
                  Switch between them in 1 click from the horizontal server tab bar at the top of your desktop without disconnecting!
                </p>
              </div>
            </div>
          )}

          {/* SLIDE 4: Powerful Built-in macOS Apps */}
          {currentStep === 3 && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className="flex items-start space-x-3.5">
                <div className="w-11 h-11 rounded-2xl bg-purple-500/20 border border-purple-400/30 flex items-center justify-center text-purple-400 shrink-0">
                  <Laptop className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white tracking-tight">
                    Built-in macOS Applications
                  </h2>
                  <p className="text-xs text-white/70 mt-0.5">
                    Everything you need to orchestrate and manage remote Linux systems
                  </p>
                </div>
              </div>

              {/* App Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="bg-black/30 border border-white/10 rounded-xl p-3 space-y-1">
                  <div className="flex items-center space-x-2 text-emerald-400 font-bold">
                    <Terminal className="w-4 h-4" />
                    <span>Terminal Studio</span>
                  </div>
                  <p className="text-[11px] text-white/60 leading-relaxed">
                    Multi-tab high-speed terminal with xterm.js, command runner, and session recording.
                  </p>
                </div>

                <div className="bg-black/30 border border-white/10 rounded-xl p-3 space-y-1">
                  <div className="flex items-center space-x-2 text-blue-400 font-bold">
                    <Folder className="w-4 h-4" />
                    <span>Finder (File Manager)</span>
                  </div>
                  <p className="text-[11px] text-white/60 leading-relaxed">
                    Dual-pane SFTP file management, chmod permission editor, and in-modal archive explorer (.zip/.tar preview).
                  </p>
                </div>

                <div className="bg-black/30 border border-white/10 rounded-xl p-3 space-y-1">
                  <div className="flex items-center space-x-2 text-cyan-400 font-bold">
                    <FileCode className="w-4 h-4" />
                    <span>Xcode Code Editor</span>
                  </div>
                  <p className="text-[11px] text-white/60 leading-relaxed">
                    Monaco IDE for editing remote server config files, nginx configs, and code scripts directly over SFTP.
                  </p>
                </div>

                <div className="bg-black/30 border border-white/10 rounded-xl p-3 space-y-1">
                  <div className="flex items-center space-x-2 text-amber-400 font-bold">
                    <Activity className="w-4 h-4" />
                    <span>Activity Monitor</span>
                  </div>
                  <p className="text-[11px] text-white/60 leading-relaxed">
                    Real-time CPU, RAM, disk, and network telemetry charts with active process management and kill.
                  </p>
                </div>
              </div>

              {/* Sudo Elevation note */}
              <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-2.5 text-xs text-emerald-300 flex items-center space-x-2">
                <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" />
                <span className="text-[11px] leading-relaxed">
                  Automatic Sudo Elevation: Non-root accounts (e.g. ubuntu, ec2-user) execute admin actions without constant password prompts.
                </span>
              </div>
            </div>
          )}

          {/* SLIDE 5: Ready to Connect & Resources */}
          {currentStep === 4 && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className="flex items-start space-x-4">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-emerald-500 via-teal-500 to-blue-600 flex items-center justify-center shadow-xl shrink-0">
                  <CheckCircle2 className="w-8 h-8 text-white" />
                </div>
                <div>
                  <h2 className="text-xl font-extrabold text-white tracking-tight">
                    You're Ready to Connect!
                  </h2>
                  <p className="text-xs text-white/70 mt-1">
                    Add your first server or import existing OpenSSH configurations
                  </p>
                </div>
              </div>

              {/* Website card */}
              <div 
                onClick={handleOpenWebsite}
                className="cursor-pointer bg-[#181a2e] hover:bg-[#1e2038] border border-blue-500/30 hover:border-blue-400 rounded-2xl p-4 flex items-center justify-between transition-all group shadow-lg"
              >
                <div className="flex items-center space-x-3">
                  <div className="w-9 h-9 rounded-xl bg-blue-500/20 flex items-center justify-center text-blue-400">
                    <Globe className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-white flex items-center space-x-1.5">
                      <span>Explore SSH Desktop Documentation</span>
                      <ExternalLink className="w-3.5 h-3.5 text-blue-400 group-hover:translate-x-0.5 transition-transform" />
                    </div>
                    <div className="text-xs text-blue-300/80 font-mono">
                      https://sshdesktop.com
                    </div>
                  </div>
                </div>
                <span className="text-xs bg-blue-600 hover:bg-blue-500 text-white font-semibold px-3 py-1.5 rounded-xl shadow-md transition-colors">
                  Open Site →
                </span>
              </div>

              {/* Quick Actions Bar */}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    handleFinish();
                    onOpenAddServer?.();
                  }}
                  className="py-3 px-4 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-bold flex items-center justify-center space-x-2 shadow-lg transition-all active:scale-95 cursor-pointer"
                >
                  <Server className="w-4 h-4" />
                  <span>+ Add Server Profile</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleFinish();
                    onOpenImportConfig?.();
                  }}
                  className="py-3 px-4 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold flex items-center justify-center space-x-2 transition-all active:scale-95 cursor-pointer"
                >
                  <Folder className="w-4 h-4 text-purple-400" />
                  <span>Import ~/.ssh/config</span>
                </button>
              </div>

              <div className="text-[11px] text-white/50 text-center">
                Need to see this guide again? Click the <span className="inline-flex items-center gap-1 font-bold text-white"><AppleMenuIcon className="w-3 h-3 inline-block" /> Apple menu</span> at the top of your screen anytime.
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer Controls */}
        <div className="px-6 py-4 border-t border-white/10 flex items-center justify-between bg-black/40">
          {/* Left: Don't show again toggle or Skip */}
          <div className="flex items-center space-x-2">
            <input
              type="checkbox"
              id="dont-show-tour"
              checked={dontShowAgain}
              onChange={e => setDontShowAgain(e.target.checked)}
              className="w-3.5 h-3.5 rounded border-white/20 bg-white/10 text-blue-600 focus:ring-0 cursor-pointer"
            />
            <label htmlFor="dont-show-tour" className="text-[11px] text-white/60 cursor-pointer select-none">
              Don't show on startup
            </label>
          </div>

          {/* Center: Stepper Dots */}
          <div className="flex items-center space-x-1.5">
            {Array.from({ length: totalSteps }).map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setCurrentStep(idx)}
                className={`w-2 h-2 rounded-full transition-all cursor-pointer ${
                  currentStep === idx 
                    ? 'w-5 bg-blue-500 shadow-sm' 
                    : 'bg-white/20 hover:bg-white/40'
                }`}
                title={`Jump to step ${idx + 1}`}
              />
            ))}
          </div>

          {/* Right: Previous & Next / Finish Buttons */}
          <div className="flex items-center space-x-2">
            {currentStep > 0 && (
              <button
                type="button"
                onClick={() => setCurrentStep(s => s - 1)}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-medium text-xs flex items-center space-x-1 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
            )}

            {currentStep < totalSteps - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentStep(s => s + 1)}
                className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center space-x-1 transition-all shadow-md active:scale-95 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleFinish}
                className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-xs flex items-center space-x-1.5 transition-all shadow-lg active:scale-95 cursor-pointer"
              >
                <span>Get Started</span>
                <Check className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}
