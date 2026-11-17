import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Rocket, Settings, Pin, PinOff, Plus, Minus, X, Maximize2
} from 'lucide-react';
import { useWindowManager } from '../lib/hooks/useWindowManager';
import { useSettingsStore, useWindowStore } from '../lib/store';
import {
  DEFAULT_PINNED_DOCK_APPS,
  resolveDockApps,
  calculateDockMagnification,
  clampAutoHideBoundary,
  validatePinnedDockApps,
  ResolvedDockItem
} from './dock-utils';
import { PortalContextMenu } from '../components/PortalContextMenu';

export default function Dock({ 
  onToggleLauncher 
}: { 
  onToggleLauncher: () => void; 
}) {
  const { openApp, windows, launchingAppId } = useWindowManager();
  const { minimizeWindow, restoreWindow, focusWindow, bringToFront, closeWindow } = useWindowStore();
  const { autoHideDock, theme } = useSettingsStore();
  
  const [isHovered, setIsHovered] = useState(false);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  // Context Menu State
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    item: ResolvedDockItem;
  } | null>(null);

  // Pinned Apps Persistence
  const [pinnedAppIds, setPinnedAppIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('sshdesktop_pinned_dock_apps_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        const validated = validatePinnedDockApps(parsed);
        if (validated.valid) return validated.pinned;
      }
    } catch {}
    return DEFAULT_PINNED_DOCK_APPS;
  });

  useEffect(() => {
    try {
      localStorage.setItem('sshdesktop_pinned_dock_apps_v1', JSON.stringify(pinnedAppIds));
    } catch {}
  }, [pinnedAppIds]);

  const togglePin = (appId: string) => {
    setPinnedAppIds(prev => {
      if (prev.includes(appId)) {
        return prev.filter(id => id !== appId);
      } else {
        return [...prev, appId];
      }
    });
  };

  const isLight = theme === 'light';

  // Hysteresis auto-hide detection to eliminate edge boundary flickering
  useEffect(() => {
    if (!autoHideDock) {
      setIsHovered(false);
      return;
    }

    const handleMouseMove = (e: MouseEvent) => {
      const nextVisible = clampAutoHideBoundary(e.clientY, window.innerHeight, isHovered, 14, 110);
      if (nextVisible !== isHovered) {
        setIsHovered(nextVisible);
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, [autoHideDock, isHovered]);

  // Click on dock icon: if focused -> minimize! If minimized/background -> restore & focus! If unopened -> open!
  const handleDockItemClick = (appId: string, appLabel: string) => {
    const existing = windows.find(w => w.appId === appId);
    if (existing) {
      if (existing.minimized) {
        restoreWindow(existing.id);
        bringToFront(existing.id);
        focusWindow(existing.id);
      } else if (existing.focused) {
        minimizeWindow(existing.id);
      } else {
        bringToFront(existing.id);
        focusWindow(existing.id);
      }
    } else {
      openApp(appId, appLabel);
    }
  };

  // Resolve full dock list: pinned apps + ephemeral running unpinned apps
  const resolvedApps = resolveDockApps(pinnedAppIds, windows);

  const isDockVisible = !autoHideDock || isHovered;

  // Total items in dock: Start (index 0) + resolvedApps (index 1..N) + Settings (index N+1)
  const totalDockItems = resolvedApps.length + 2;
  const settingsIndex = resolvedApps.length + 1;

  const startScale = calculateDockMagnification(0, hoveredIndex, 1.28, 2);
  const startYOffset = hoveredIndex !== null && startScale > 1.0 ? -(startScale - 1.0) * 22 : 0;

  const settingsScale = calculateDockMagnification(settingsIndex, hoveredIndex, 1.28, 2);
  const settingsYOffset = hoveredIndex !== null && settingsScale > 1.0 ? -(settingsScale - 1.0) * 22 : 0;

  return (
    <>
      {/* Auto-Hide Hover Trigger Area at bottom edge of screen */}
      {autoHideDock && (
        <div 
          onMouseEnter={() => setIsHovered(true)}
          className="fixed bottom-0 left-0 right-0 h-3 z-[999997] pointer-events-auto"
        />
      )}

      {/* Dock Container - Centered */}
      <div 
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => {
          setHoveredIndex(null);
          if (autoHideDock) setIsHovered(false);
        }}
        className="fixed bottom-2 z-[999998] pointer-events-auto transition-transform duration-300 ease-out overflow-visible"
        style={{
          left: '50%',
          transform: `translateX(-50%) translateY(${isDockVisible ? '0' : 'calc(100% + 24px)'})`,
        }}
      >
        <motion.div
          initial={{ y: 80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ type: 'spring', damping: 22, stiffness: 280 }}
          className={`dock-bar backdrop-blur-3xl rounded-[20px] px-2 py-1.5 flex items-end space-x-1 border shadow-2xl transition-all max-w-[calc(100vw-24px)] flex-nowrap overflow-visible ${
            isLight
              ? 'bg-white/75 border-black/10 text-slate-800 shadow-[0_20px_50px_rgba(0,0,0,0.15)] ring-1 ring-black/5'
              : 'bg-black/40 border-white/20 text-white shadow-[0_25px_50px_rgba(0,0,0,0.6),inset_0_1px_1px_rgba(255,255,255,0.3)] ring-1 ring-black/10'
          }`}
        >
          {/* 1st: START / Launchpad Button */}
          <div
            onMouseEnter={() => setHoveredIndex(0)}
            className="flex flex-col items-center justify-end"
          >
            <DockSquircleItem
              icon={Rocket}
              label="Start / Launchpad"
              tileBg="from-[#2563eb] via-[#3b82f6] to-[#6366f1]"
              iconColor="#ffffff"
              scale={startScale}
              yOffset={startYOffset}
              onClick={onToggleLauncher}
              isLight={isLight}
            />
          </div>
          
          {/* Separator between Start and Software */}
          <div className={`w-px h-6 mx-0.5 self-center ${isLight ? 'bg-black/10' : 'bg-white/15'}`} />
          
          {/* 2nd: Software Applications (Pinned + Unpinned Running) */}
          {resolvedApps.map((app, idx) => {
            const itemIndex = idx + 1;
            const scale = calculateDockMagnification(itemIndex, hoveredIndex, 1.28, 2);
            const yOffset = hoveredIndex !== null && scale > 1.0 ? -(scale - 1.0) * 22 : 0;

            return (
              <div
                key={app.id}
                onMouseEnter={() => setHoveredIndex(itemIndex)}
                className="flex flex-col items-center justify-end"
              >
                <DockSquircleItem
                  icon={app.icon}
                  label={app.label}
                  tileBg={app.tileBg}
                  iconColor={app.iconColor}
                  scale={scale}
                  yOffset={yOffset}
                  isActive={app.isActive}
                  hasMinimized={app.hasMinimized}
                  isOpen={app.isOpen}
                  openCount={app.openCount}
                  isLaunching={launchingAppId === app.id}
                  onClick={() => handleDockItemClick(app.id, app.label)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setContextMenu({
                      x: e.clientX,
                      y: e.clientY - 140,
                      item: app,
                    });
                  }}
                  isLight={isLight}
                />
              </div>
            );
          })}

          {/* Separator */}
          <div className={`w-px h-6 mx-0.5 self-center ${isLight ? 'bg-black/10' : 'bg-white/15'}`} />

          {/* System Settings */}
          <div
            onMouseEnter={() => setHoveredIndex(settingsIndex)}
            className="flex flex-col items-center justify-end"
          >
            <DockSquircleItem
              icon={Settings}
              label="System Settings"
              tileBg="from-[#94a3b8] via-[#64748b] to-[#475569]"
              iconColor="#ffffff"
              scale={settingsScale}
              yOffset={settingsYOffset}
              isActive={windows.some(w => w.appId === 'settings' && !w.minimized && w.focused)}
              hasMinimized={windows.some(w => w.appId === 'settings' && w.minimized)}
              isOpen={windows.some(w => w.appId === 'settings')}
              openCount={windows.filter(w => w.appId === 'settings').length}
              isLaunching={launchingAppId === 'settings'}
              onClick={() => handleDockItemClick('settings', 'System Settings')}
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({
                  x: e.clientX,
                  y: e.clientY - 120,
                  item: {
                    id: 'settings',
                    label: 'System Settings',
                    tileBg: 'from-[#94a3b8] via-[#64748b] to-[#475569]',
                    iconColor: '#ffffff',
                    icon: Settings,
                    isPinned: true,
                    isOpen: windows.some(w => w.appId === 'settings'),
                    isActive: windows.some(w => w.appId === 'settings' && !w.minimized && w.focused),
                    hasMinimized: windows.some(w => w.appId === 'settings' && w.minimized),
                    openCount: windows.filter(w => w.appId === 'settings').length,
                  },
                });
              }}
              isLight={isLight}
            />
          </div>
        </motion.div>
      </div>

      {/* Dock Item Right-Click Context Menu */}
      {contextMenu && (
        <PortalContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          className="w-48 bg-[#1e1e2e]/95 backdrop-blur-xl border border-white/15 rounded-xl shadow-2xl py-1.5 text-xs text-gray-200 select-none z-[999999]"
        >
          <div className="px-3 py-1 font-semibold text-white border-b border-white/10 mb-1 flex items-center justify-between">
            <span className="truncate">{contextMenu.item.label}</span>
            {contextMenu.item.openCount > 0 && (
              <span className="text-[10px] text-blue-400 font-mono bg-blue-500/15 px-1.5 py-0.2 rounded-full border border-blue-500/30">
                {contextMenu.item.openCount} open
              </span>
            )}
          </div>

          <button
            onClick={() => {
              openApp(contextMenu.item.id, contextMenu.item.label);
              setContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Open New Window</span>
          </button>

          {contextMenu.item.isOpen && (
            <>
              {contextMenu.item.isActive ? (
                <button
                  onClick={() => {
                    windows
                      .filter(w => w.appId === contextMenu.item.id && !w.minimized)
                      .forEach(w => minimizeWindow(w.id));
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                  <span>Minimize Window</span>
                </button>
              ) : (
                <button
                  onClick={() => {
                    const wins = windows.filter(w => w.appId === contextMenu.item.id);
                    wins.forEach(w => {
                      if (w.minimized) restoreWindow(w.id);
                      bringToFront(w.id);
                      focusWindow(w.id);
                    });
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Bring to Front</span>
                </button>
              )}
            </>
          )}

          {contextMenu.item.id !== 'settings' && (
            <button
              onClick={() => {
                togglePin(contextMenu.item.id);
                setContextMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center gap-2 transition-colors border-t border-white/5 cursor-pointer"
            >
              {contextMenu.item.isPinned ? (
                <>
                  <PinOff className="w-3.5 h-3.5 text-amber-400" />
                  <span>Remove from Dock</span>
                </>
              ) : (
                <>
                  <Pin className="w-3.5 h-3.5 text-blue-400" />
                  <span>Keep in Dock</span>
                </>
              )}
            </button>
          )}

          {contextMenu.item.isOpen && (
            <button
              onClick={() => {
                windows
                  .filter(w => w.appId === contextMenu.item.id)
                  .forEach(w => closeWindow(w.id));
                setContextMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-red-600 hover:text-white text-red-300 flex items-center gap-2 transition-colors border-t border-white/5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Quit Application</span>
            </button>
          )}
        </PortalContextMenu>
      )}
    </>
  );
}

function DockSquircleItem({ 
  icon: Icon, 
  label, 
  tileBg,
  iconColor = '#ffffff',
  scale = 1.0,
  yOffset = 0,
  isActive, 
  hasMinimized, 
  isOpen, 
  openCount = 0,
  isLaunching, 
  onClick, 
  onContextMenu,
  isLight 
}: { 
  icon: React.ElementType; 
  label: string; 
  tileBg: string; 
  iconColor?: string; 
  scale?: number;
  yOffset?: number;
  isActive?: boolean; 
  hasMinimized?: boolean; 
  isOpen?: boolean; 
  openCount?: number;
  isLaunching?: boolean; 
  onClick: () => void; 
  onContextMenu?: (e: React.MouseEvent) => void;
  isLight?: boolean; 
}) {
  return (
    <div className="relative group flex flex-col items-center justify-end shrink-0 hover:z-30 z-10 origin-bottom">
      <motion.button
        animate={{ scale, y: yOffset }}
        transition={{ type: 'spring', stiffness: 450, damping: 25 }}
        whileTap={{ scale: 0.92 }}
        onClick={onClick}
        onContextMenu={onContextMenu}
        aria-label={label}
        className={`relative p-0.5 rounded-xl flex flex-col items-center justify-center cursor-pointer select-none origin-bottom focus:outline-none ${
          isLaunching ? 'animate-dock-bounce' : ''
        }`}
      >
        {/* Authentic macOS Squircle Tile */}
        <div 
          className={`w-10 h-10 rounded-[12px] bg-gradient-to-b ${tileBg} flex items-center justify-center shadow-md border border-white/20 relative overflow-hidden transition-all group-hover:shadow-[0_12px_24px_rgba(0,0,0,0.5)]`}
        >
          {/* Subtle glass reflection sheen on top half */}
          <div className="absolute top-0 left-0 right-0 h-1/2 bg-gradient-to-b from-white/30 to-transparent pointer-events-none" />
          
          <Icon className="w-4.5 h-4.5 drop-shadow-md relative z-10" style={{ color: iconColor }} />
        </div>

        {/* Running Window Instance Badge if > 1 open */}
        {openCount > 1 && (
          <span className="absolute -top-1 -right-1 bg-blue-600 text-[9px] font-bold text-white rounded-full w-4 h-4 flex items-center justify-center border border-white/40 shadow-sm z-20">
            {openCount}
          </span>
        )}

        {/* Tooltip */}
        <span className={`absolute -top-10 backdrop-blur-xl text-xs font-medium px-2.5 py-1 rounded-lg opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none transition-opacity duration-150 shadow-2xl font-sans z-50 ${
          isLight 
            ? 'bg-white/95 text-slate-900 border border-black/10 shadow-lg' 
            : 'bg-[#1e1e2e]/95 text-white border border-white/15'
        }`}>
          {label}
        </span>
      </motion.button>

      {/* Indicator Dot Tray (Fixed at dock bottom shelf, doesn't jump on hover) */}
      <div className="h-1.5 flex items-center justify-center mt-0.5 pointer-events-none">
        {isActive && (
          <motion.span
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            className={`w-1 h-1 rounded-full ${
              isLight ? 'bg-blue-600 shadow-[0_0_6px_rgba(37,99,235,0.8)]' : 'bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)]'
            }`}
          />
        )}
        
        {isOpen && !isActive && !hasMinimized && (
          <span className={`w-1 h-1 rounded-full ${isLight ? 'bg-slate-400' : 'bg-white/50'}`} />
        )}

        {hasMinimized && !isActive && (
          <span className={`w-1 h-1 rounded-full ${isLight ? 'bg-amber-500' : 'bg-amber-300'}`} />
        )}
      </div>
    </div>
  );
}
