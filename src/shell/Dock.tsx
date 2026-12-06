import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Rocket, Settings, Pin, PinOff, Plus, Minus, X, Maximize2, Minimize2, Check
} from 'lucide-react';
import { useWindowManager } from '../lib/hooks/useWindowManager';
import { useSettingsStore, useWindowStore } from '../lib/store';
import {
  DEFAULT_PINNED_DOCK_APPS,
  resolveDockApps,
  calculateDockMagnification,
  clampEdgeAutoHideBoundary,
  ResolvedDockItem
} from './dock-utils';
import { DockPosition } from './window-layout-utils';
import { PortalContextMenu } from '../components/PortalContextMenu';

interface DockEdgeVisualConfig {
  vertical: boolean;
  hotspotClass: string;
  containerClass: string;
  getContainerStyle: (visible: boolean) => React.CSSProperties;
  motionInitial: { x?: number; y?: number; opacity: number };
  barClass: string;
  itemWrapperClass: string;
  separatorClass: string;
  tooltipClass: string;
  indicatorClass: string;
  itemFlexClass: string;
  getHoverAnim: (scale: number, yOffset: number) => { scale: number; x?: number; y?: number };
  getContextMenuCoords: (e: React.MouseEvent) => { x: number; y: number };
}

const DOCK_EDGE_CONFIG: Record<DockPosition, DockEdgeVisualConfig> = {
  bottom: {
    vertical: false,
    hotspotClass: 'fixed bottom-0 left-0 right-0 h-3 z-[999997] pointer-events-auto',
    containerClass: 'bottom-2',
    getContainerStyle: (visible) => ({
      left: '50%',
      transform: `translateX(-50%) translateY(${visible ? '0' : 'calc(100% + 24px)'})`,
    }),
    motionInitial: { y: 80, opacity: 0 },
    barClass: 'items-end space-x-1 px-2 py-1.5 max-w-[calc(100vw-24px)]',
    itemWrapperClass: 'flex flex-col items-center justify-end',
    separatorClass: 'w-px h-6 mx-0.5 self-center',
    tooltipClass: '-top-10',
    indicatorClass: 'h-1.5 mt-0.5',
    itemFlexClass: 'flex-col items-center justify-end origin-bottom',
    getHoverAnim: (scale, yOffset) => ({ scale, y: yOffset }),
    getContextMenuCoords: (e) => ({ x: e.clientX, y: Math.max(40, e.clientY - 190) }),
  },
  top: {
    vertical: false,
    hotspotClass: 'fixed top-8 left-0 right-0 h-3 z-[999997] pointer-events-auto',
    containerClass: 'top-10',
    getContainerStyle: (visible) => ({
      left: '50%',
      transform: `translateX(-50%) translateY(${visible ? '0' : 'calc(-100% - 48px)'})`,
    }),
    motionInitial: { y: -80, opacity: 0 },
    barClass: 'items-start space-x-1 px-2 py-1.5 max-w-[calc(100vw-24px)]',
    itemWrapperClass: 'flex flex-col items-center justify-start',
    separatorClass: 'w-px h-6 mx-0.5 self-center',
    tooltipClass: '-bottom-10',
    indicatorClass: 'h-1.5 mb-0.5',
    itemFlexClass: 'flex-col-reverse items-center justify-start origin-top',
    getHoverAnim: (scale, yOffset) => ({ scale, y: -yOffset }),
    getContextMenuCoords: (e) => ({ x: e.clientX, y: Math.max(44, e.clientY + 14) }),
  },
  left: {
    vertical: true,
    hotspotClass: 'fixed top-8 left-0 bottom-0 w-3 z-[999997] pointer-events-auto',
    containerClass: 'left-2',
    getContainerStyle: (visible) => ({
      top: 'calc(50% + 16px)',
      transform: `translateY(-50%) translateX(${visible ? '0' : 'calc(-100% - 24px)'})`,
    }),
    motionInitial: { x: -80, opacity: 0 },
    barClass: 'flex-col items-center space-y-1 py-2 px-1.5 max-h-[calc(100vh-52px)]',
    itemWrapperClass: 'flex flex-row items-center',
    separatorClass: 'h-px w-6 my-0.5 self-center',
    tooltipClass: 'left-12 top-1/2 -translate-y-1/2',
    indicatorClass: 'w-1.5 mr-0.5',
    itemFlexClass: 'flex-row-reverse items-center origin-left',
    getHoverAnim: (scale, yOffset) => ({ scale: 1 + (scale - 1) * 0.6, x: -yOffset * 0.45 }),
    getContextMenuCoords: (e) => ({ x: e.clientX + 12, y: e.clientY }),
  },
  right: {
    vertical: true,
    hotspotClass: 'fixed top-8 right-0 bottom-0 w-3 z-[999997] pointer-events-auto',
    containerClass: 'right-2',
    getContainerStyle: (visible) => ({
      top: 'calc(50% + 16px)',
      transform: `translateY(-50%) translateX(${visible ? '0' : 'calc(100% + 24px)'})`,
    }),
    motionInitial: { x: 80, opacity: 0 },
    barClass: 'flex-col items-center space-y-1 py-2 px-1.5 max-h-[calc(100vh-52px)]',
    itemWrapperClass: 'flex flex-row items-center',
    separatorClass: 'h-px w-6 my-0.5 self-center',
    tooltipClass: 'right-12 top-1/2 -translate-y-1/2',
    indicatorClass: 'w-1.5 ml-0.5',
    itemFlexClass: 'flex-row items-center origin-right',
    getHoverAnim: (scale, yOffset) => ({ scale: 1 + (scale - 1) * 0.6, x: yOffset * 0.45 }),
    getContextMenuCoords: (e) => ({ x: Math.max(8, e.clientX - 210), y: e.clientY }),
  },
};

const DOCK_POSITIONS: readonly DockPosition[] = ['bottom', 'left', 'right', 'top'];

export default function Dock({
  onToggleLauncher,
}: {
  onToggleLauncher: () => void;
}) {
  const { openApp, windows, launchingAppId } = useWindowManager();
  const { minimizeWindow, restoreWindow, focusWindow, bringToFront, closeWindow } = useWindowStore();
  const { autoHideDock, dockPosition, theme, pinnedApps, togglePinApp, updateSettings } = useSettingsStore();

  const effectiveDockPos: DockPosition = DOCK_POSITIONS.includes(dockPosition) ? dockPosition : 'bottom';
  const edgeCfg = DOCK_EDGE_CONFIG[effectiveDockPos];

  const [isHovered, setIsHovered] = useState(false);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    item: ResolvedDockItem;
  } | null>(null);

  const pinnedAppIds =
    Array.isArray(pinnedApps) && pinnedApps.length > 0 ? pinnedApps : DEFAULT_PINNED_DOCK_APPS;

  const isLight = theme === 'light';

  useEffect(() => {
    setHoveredIndex(null);
  }, [effectiveDockPos]);

  // Edge-aware hysteresis auto-hide detection
  useEffect(() => {
    if (!autoHideDock) {
      setIsHovered(false);
      return;
    }

    const handleMouseMove = (e: MouseEvent) => {
      const nextVisible = clampEdgeAutoHideBoundary(
        e.clientX,
        e.clientY,
        window.innerWidth,
        window.innerHeight,
        effectiveDockPos,
        isHovered,
        32,
        14,
        110
      );
      if (nextVisible !== isHovered) {
        setIsHovered(nextVisible);
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, [autoHideDock, effectiveDockPos, isHovered]);

  const handleDockItemClick = (appId: string, appLabel: string) => {
    const existing = windows.find((w) => w.appId === appId);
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

  const resolvedApps = resolveDockApps(pinnedAppIds, windows);
  const isDockVisible = !autoHideDock || isHovered;
  const settingsIndex = resolvedApps.length + 1;

  const getItemOffset = (index: number) => {
    const scale = calculateDockMagnification(index, hoveredIndex, 1.28, 2);
    const yOffset = hoveredIndex !== null && scale > 1.0 ? -(scale - 1.0) * 22 : 0;
    return { scale, yOffset };
  };

  const startOffset = getItemOffset(0);
  const settingsOffset = getItemOffset(settingsIndex);

  const openItemContextMenu = (e: React.MouseEvent, item: ResolvedDockItem) => {
    e.preventDefault();
    const coords = edgeCfg.getContextMenuCoords(e);
    setContextMenu({ ...coords, item });
  };

  return (
    <>
      {autoHideDock && (
        <div
          onMouseEnter={() => setIsHovered(true)}
          className={edgeCfg.hotspotClass}
        />
      )}

      <div
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => {
          setHoveredIndex(null);
          if (autoHideDock) setIsHovered(false);
        }}
        className={`fixed z-[999998] pointer-events-auto transition-transform duration-300 ease-out overflow-visible ${edgeCfg.containerClass}`}
        style={edgeCfg.getContainerStyle(isDockVisible)}
      >
        <motion.div
          key={effectiveDockPos}
          initial={edgeCfg.motionInitial}
          animate={{ x: 0, y: 0, opacity: 1 }}
          transition={{ type: 'spring', damping: 24, stiffness: 300 }}
          className={`dock-bar backdrop-blur-3xl rounded-[20px] flex border shadow-2xl transition-all flex-nowrap overflow-visible ${edgeCfg.barClass} ${
            isLight
              ? 'bg-white/75 border-black/10 text-slate-800 shadow-[0_20px_50px_rgba(0,0,0,0.15)] ring-1 ring-black/5'
              : 'bg-black/40 border-white/20 text-white shadow-[0_25px_50px_rgba(0,0,0,0.6),inset_0_1px_1px_rgba(255,255,255,0.3)] ring-1 ring-black/10'
          }`}
        >
          {/* 1st: START / Launchpad Button */}
          <div onMouseEnter={() => setHoveredIndex(0)} className={edgeCfg.itemWrapperClass}>
            <DockSquircleItem
              icon={Rocket}
              label="Start / Launchpad"
              tileBg="from-[#2563eb] via-[#3b82f6] to-[#6366f1]"
              iconColor="#ffffff"
              scale={startOffset.scale}
              yOffset={startOffset.yOffset}
              onClick={onToggleLauncher}
              isLight={isLight}
              edgeConfig={edgeCfg}
            />
          </div>

          <div className={`${edgeCfg.separatorClass} ${isLight ? 'bg-black/10' : 'bg-white/15'}`} />

          {/* 2nd: Software Applications (Pinned + Unpinned Running) */}
          {resolvedApps.map((app, idx) => {
            const itemIndex = idx + 1;
            const { scale, yOffset } = getItemOffset(itemIndex);

            return (
              <div
                key={app.id}
                onMouseEnter={() => setHoveredIndex(itemIndex)}
                className={edgeCfg.itemWrapperClass}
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
                  onContextMenu={(e) => openItemContextMenu(e, app)}
                  isLight={isLight}
                  edgeConfig={edgeCfg}
                />
              </div>
            );
          })}

          <div className={`${edgeCfg.separatorClass} ${isLight ? 'bg-black/10' : 'bg-white/15'}`} />

          {/* System Settings */}
          <div onMouseEnter={() => setHoveredIndex(settingsIndex)} className={edgeCfg.itemWrapperClass}>
            <DockSquircleItem
              icon={Settings}
              label="System Settings"
              tileBg="from-[#94a3b8] via-[#64748b] to-[#475569]"
              iconColor="#ffffff"
              scale={settingsOffset.scale}
              yOffset={settingsOffset.yOffset}
              isActive={windows.some((w) => w.appId === 'settings' && !w.minimized && w.focused)}
              hasMinimized={windows.some((w) => w.appId === 'settings' && w.minimized)}
              isOpen={windows.some((w) => w.appId === 'settings')}
              openCount={windows.filter((w) => w.appId === 'settings').length}
              isLaunching={launchingAppId === 'settings'}
              onClick={() => handleDockItemClick('settings', 'System Settings')}
              onContextMenu={(e) =>
                openItemContextMenu(e, {
                  id: 'settings',
                  label: 'System Settings',
                  tileBg: 'from-[#94a3b8] via-[#64748b] to-[#475569]',
                  iconColor: '#ffffff',
                  icon: Settings,
                  isPinned: true,
                  isOpen: windows.some((w) => w.appId === 'settings'),
                  isActive: windows.some((w) => w.appId === 'settings' && !w.minimized && w.focused),
                  hasMinimized: windows.some((w) => w.appId === 'settings' && w.minimized),
                  openCount: windows.filter((w) => w.appId === 'settings').length,
                })
              }
              isLight={isLight}
              edgeConfig={edgeCfg}
            />
          </div>
        </motion.div>
      </div>

      {/* Dock Item & Start Bar Layout Right-Click Context Menu */}
      {contextMenu && (
        <PortalContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          className="w-56 bg-[#1e1e2e]/95 backdrop-blur-xl border border-white/15 rounded-xl shadow-2xl py-1.5 text-xs text-gray-200 select-none z-[999999]"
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
                      .filter((w) => w.appId === contextMenu.item.id && !w.minimized)
                      .forEach((w) => minimizeWindow(w.id));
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
                    const wins = windows.filter((w) => w.appId === contextMenu.item.id);
                    wins.forEach((w) => {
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
                togglePinApp(contextMenu.item.id);
                setContextMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center gap-2 transition-colors border-t border-white/5 cursor-pointer"
            >
              {contextMenu.item.isPinned ? (
                <>
                  <PinOff className="w-3.5 h-3.5 text-amber-400" />
                  <span>Remove from Start Bar</span>
                </>
              ) : (
                <>
                  <Pin className="w-3.5 h-3.5 text-blue-400" />
                  <span>Keep in Start Bar</span>
                </>
              )}
            </button>
          )}

          {contextMenu.item.isOpen && (
            <button
              onClick={() => {
                windows
                  .filter((w) => w.appId === contextMenu.item.id)
                  .forEach((w) => closeWindow(w.id));
                setContextMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-red-600 hover:text-white text-red-300 flex items-center gap-2 transition-colors border-t border-white/5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Quit Application</span>
            </button>
          )}

          {/* Quick Start Bar Position & Auto-Hide Controls */}
          <div className="mt-1 pt-1.5 border-t border-white/10 px-2.5 pb-1 space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
              Start Bar Position
            </div>
            <div className="grid grid-cols-4 gap-1 bg-black/30 p-0.5 rounded-lg border border-white/10">
              {DOCK_POSITIONS.map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => {
                    updateSettings({ dockPosition: pos });
                    setContextMenu(null);
                  }}
                  className={`py-1 rounded text-[10px] capitalize transition-all cursor-pointer ${
                    effectiveDockPos === pos
                      ? 'bg-blue-600 text-white font-semibold shadow-sm'
                      : 'text-gray-300 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {pos}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                updateSettings({ autoHideDock: !autoHideDock });
                setContextMenu(null);
              }}
              className="w-full text-left px-1.5 py-1 hover:bg-blue-600 hover:text-white rounded-md flex items-center justify-between transition-colors cursor-pointer text-[11px]"
            >
              <span className="flex items-center gap-1.5">
                <Minimize2 className="w-3 h-3 text-cyan-400" />
                <span>Auto-Hide Start Bar</span>
              </span>
              {autoHideDock && <Check className="w-3 h-3 text-blue-400" />}
            </button>
          </div>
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
  isLight,
  edgeConfig,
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
  edgeConfig: DockEdgeVisualConfig;
}) {
  return (
    <div className={`relative group flex shrink-0 hover:z-30 z-10 ${edgeConfig.itemFlexClass}`}>
      <motion.button
        animate={edgeConfig.getHoverAnim(scale, yOffset)}
        transition={{ type: 'spring', stiffness: 450, damping: 25 }}
        whileTap={{ scale: 0.92 }}
        onClick={onClick}
        onContextMenu={onContextMenu}
        aria-label={label}
        className={`relative p-0.5 rounded-xl flex flex-col items-center justify-center cursor-pointer select-none focus:outline-none ${
          isLaunching ? 'animate-dock-bounce' : ''
        }`}
      >
        {/* Authentic macOS Squircle Tile */}
        <div
          className={`w-10 h-10 rounded-[12px] bg-gradient-to-b ${tileBg} flex items-center justify-center shadow-md border border-white/20 relative overflow-hidden transition-all group-hover:shadow-[0_12px_24px_rgba(0,0,0,0.5)]`}
        >
          <div className="absolute top-0 left-0 right-0 h-1/2 bg-gradient-to-b from-white/30 to-transparent pointer-events-none" />
          <Icon className="w-4.5 h-4.5 drop-shadow-md relative z-10" style={{ color: iconColor }} />
        </div>

        {openCount > 1 && (
          <span className="absolute -top-1 -right-1 bg-blue-600 text-[9px] font-bold text-white rounded-full w-4 h-4 flex items-center justify-center border border-white/40 shadow-sm z-20">
            {openCount}
          </span>
        )}

        {/* Tooltip */}
        <span
          className={`absolute ${edgeConfig.tooltipClass} backdrop-blur-xl text-xs font-medium px-2.5 py-1 rounded-lg opacity-0 group-hover:opacity-100 whitespace-nowrap pointer-events-none transition-opacity duration-150 shadow-2xl font-sans z-50 ${
            isLight
              ? 'bg-white/95 text-slate-900 border border-black/10 shadow-lg'
              : 'bg-[#1e1e2e]/95 text-white border border-white/15'
          }`}
        >
          {label}
        </span>
      </motion.button>

      {/* Indicator Dot Tray (Fixed at dock shelf, doesn't jump on hover) */}
      <div className={`${edgeConfig.indicatorClass} flex items-center justify-center pointer-events-none`}>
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
