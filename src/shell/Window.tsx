import React, { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import { Rnd } from 'react-rnd';
import { useWindowStore, useSettingsStore } from '../lib/store';
import { appConfirm } from '../lib/app-dialog';
import { WindowState } from '../lib/types';
import { useApiStore } from '../apps/api/apiStore';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  RefreshCw, Maximize2, Minimize2, SplitSquareVertical, 
  LayoutGrid, Columns, Monitor, X
} from 'lucide-react';
import {
  calculateUsableDesktopArea,
  calculateAeroSnapLayout,
  clampWindowCoordinates
} from './window-layout-utils';
import { WindowContext } from './WindowContext';

export default function Window({
  window: win,
  isServerActive = true,
  children,
}: {
  window: WindowState;
  isServerActive?: boolean;
  children: React.ReactNode;
}) {
  const { 
    focusWindow, closeWindow, minimizeWindow, maximizeWindow, 
    snapWindow, toggleFullscreen, updatePosition, updateSize, bringToFront,
    restoreToNormal
  } = useWindowStore();
  const launchingAppId = useWindowStore((state) => state.launchingAppId);
  const { theme, autoHideDock, dockPosition } = useSettingsStore();
  const isLight = theme === 'light';

  const [controlsHovered, setControlsHovered] = useState(false);
  const [showSnapMenu, setShowSnapMenu] = useState(false);
  const snapMenuTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragStartPos = useRef<{ x: number; y: number } | null>(null);
  const rndRef = useRef<Rnd | null>(null);

  // Modal portal container for window-scoped dialogs
  const [modalContainer, setModalContainer] = useState<HTMLDivElement | null>(null);

  const windowContextValue = useMemo(() => ({
    windowId: win.id,
    appId: win.appId,
    serverId: win.serverId,
    isServerActive: Boolean(isServerActive),
    isFocused: Boolean(win.focused),
    modalContainer,
    focusWindow: () => focusWindow(win.id),
    bringToFront: () => bringToFront(win.id),
  }), [win.id, win.appId, win.serverId, isServerActive, win.focused, modalContainer, focusWindow, bringToFront]);

  // Viewport tracking for precise pixel math
  const [viewport, setViewport] = useState({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  });

  const isBusy = launchingAppId === win.appId;
  const isFullScreen = !!win.fullscreen;
  const isMaximized = !!win.maximized || win.snapState === 'maximize';
  const isSnapped = !!win.snapState && win.snapState !== 'none';
  const isFixedLayout = isFullScreen || isMaximized || isSnapped;

  // Viewport resize tracking and off-screen window reclamation
  useEffect(() => {
    const handleResize = () => {
      const newVp = { w: window.innerWidth, h: window.innerHeight };
      setViewport(newVp);
      if (!isFixedLayout && !win.minimized) {
        const usableArea = calculateUsableDesktopArea(newVp, { autoHideDock, dockPosition });
        const { x: clampedX, y: clampedY } = clampWindowCoordinates(win.x, win.y, win.width, win.height, usableArea);
        if (clampedX !== win.x || clampedY !== win.y) {
          updatePosition(win.id, clampedX, clampedY);
        }
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isFixedLayout, win.minimized, win.x, win.y, win.width, win.height, autoHideDock, dockPosition, win.id, updatePosition]);

  // Re-clamp floating window coordinates whenever dock position or auto-hide changes
  useEffect(() => {
    if (isFixedLayout || win.minimized) return;
    const usableArea = calculateUsableDesktopArea(viewport, { autoHideDock, dockPosition });
    const { x: clampedX, y: clampedY } = clampWindowCoordinates(win.x, win.y, win.width, win.height, usableArea);
    if (clampedX !== win.x || clampedY !== win.y) {
      updatePosition(win.id, clampedX, clampedY);
    }
  }, [dockPosition, autoHideDock]);

  // Listen for Escape to exit full screen
  useEffect(() => {
    if (!win.focused || !isFullScreen) return;
    const handleWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        toggleFullscreen(win.id);
      }
    };
    window.addEventListener('keydown', handleWindowKeyDown);
    return () => window.removeEventListener('keydown', handleWindowKeyDown);
  }, [win.focused, isFullScreen, win.id, toggleFullscreen]);

  // Exact desktop boundary geometry using layout engine
  const usableArea = calculateUsableDesktopArea(viewport, { autoHideDock, dockPosition });
  const topBarH = usableArea.top;
  const usableH = usableArea.height;

  let currentSize = { width: win.width, height: win.height };
  let currentPos = { x: win.x, y: win.y };

  if (isFullScreen) {
    currentSize = { width: viewport.w, height: viewport.h };
    currentPos = { x: 0, y: 0 };
  } else if (win.snapState && win.snapState !== 'none') {
    const snapBounds = calculateAeroSnapLayout(win.snapState, usableArea);
    currentSize = { width: snapBounds.width, height: snapBounds.height };
    currentPos = { x: snapBounds.x, y: snapBounds.y };
  } else if (isMaximized) {
    const maxBounds = calculateAeroSnapLayout('maximize', usableArea);
    currentSize = { width: maxBounds.width, height: maxBounds.height };
    currentPos = { x: maxBounds.x, y: maxBounds.y };
  }

  // Prevent react-rnd offsetFromParent drift (e.g. if mounted while hidden via display:none
  // or minimized, or when toggling maximize/fullscreen across viewport/dock updates).
  useLayoutEffect(() => {
    if (!isServerActive || win.minimized || !rndRef.current) return;
    const rndAny = rndRef.current as any;
    rndAny.offsetFromParent = { left: 0, top: 0 };
    rndRef.current.updatePosition(currentPos);
    rndRef.current.updateSize(currentSize);
  }, [
    isServerActive,
    win.minimized,
    isFullScreen,
    isMaximized,
    win.snapState,
    currentPos.x,
    currentPos.y,
    currentSize.width,
    currentSize.height,
  ]);

  const [snapPreview, setSnapPreview] = useState<'none' | 'maximize' | 'left' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'>('none');

  useEffect(() => {
    return () => {
      if (snapMenuTimeoutRef.current) {
        clearTimeout(snapMenuTimeoutRef.current);
      }
    };
  }, []);

  const handleGreenButtonHoverEnter = () => {
    if (snapMenuTimeoutRef.current) clearTimeout(snapMenuTimeoutRef.current);
    snapMenuTimeoutRef.current = setTimeout(() => {
      setShowSnapMenu(true);
    }, 280);
  };

  const handleGreenButtonHoverLeave = () => {
    if (snapMenuTimeoutRef.current) clearTimeout(snapMenuTimeoutRef.current);
    snapMenuTimeoutRef.current = setTimeout(() => {
      setShowSnapMenu(false);
    }, 350);
  };

  const previewBounds = snapPreview !== 'none' ? calculateAeroSnapLayout(snapPreview, usableArea) : null;

  return (
    <>
      {/* Windows-style Aero Snap Preview Box on Screen Edges */}
      {previewBounds && (
        <div 
          className="fixed pointer-events-none z-[99990] bg-blue-500/25 border-2 border-blue-400 rounded-2xl shadow-[0_0_40px_rgba(59,130,246,0.3)] transition-all duration-100"
          style={{
            top: previewBounds.y,
            left: previewBounds.x,
            width: previewBounds.width,
            height: previewBounds.height,
          }}
        />
      )}

      <Rnd
        ref={rndRef}
        data-window="true"
        size={currentSize}
        position={currentPos}
        bounds={undefined}
        cancel=".mac-traffic-light, .window-controls, button, input, textarea, select, .no-drag, [data-no-drag]"
        dragHandleClassName="drag-handle"
        disableDragging={isFullScreen}
        enableResizing={!isFullScreen && !isMaximized}
        onDragStart={(e: any, d) => {
          dragStartPos.current = { x: e.clientX ?? d.x, y: e.clientY ?? d.y };
        }}
        onDrag={(e: any, d) => {
          if (isFullScreen) return;

          // If dragging a fullscreen, maximized or snapped window, break out cleanly into normal floating size only when dragged > 10px
          if (isMaximized || isSnapped) {
            const startX = dragStartPos.current?.x ?? d.x;
            const startY = dragStartPos.current?.y ?? d.y;
            const mouseX = e.clientX ?? d.x;
            const mouseY = e.clientY ?? d.y;
            const dist = Math.hypot(mouseX - startX, mouseY - startY);
            if (dist > 10) {
              const restoredWidth = win.width || 850;
              const newX = Math.round(mouseX - Math.floor(restoredWidth / 2));
              const newY = Math.round(Math.max(topBarH, mouseY - 15));
              restoreToNormal(win.id, newX, newY);
            }
            return;
          }

          const mouseX = e.clientX ?? d.x;
          const mouseY = e.clientY ?? d.y;

          // Detect Aero Snap zones along edges
          if (mouseY <= 38) {
            setSnapPreview('maximize');
          } else if (mouseX <= 20) {
            if (mouseY <= topBarH + 65) setSnapPreview('top-left');
            else if (mouseY >= usableH - 45) setSnapPreview('bottom-left');
            else setSnapPreview('left');
          } else if (mouseX >= viewport.w - 20) {
            if (mouseY <= topBarH + 65) setSnapPreview('top-right');
            else if (mouseY >= usableH - 45) setSnapPreview('bottom-right');
            else setSnapPreview('right');
          } else {
            setSnapPreview('none');
          }
        }}
        onDragStop={(e: any, d) => {
          dragStartPos.current = null;
          const preview = snapPreview;
          setSnapPreview('none');

          const mouseX = e.clientX ?? d.x;
          const mouseY = e.clientY ?? d.y;

          if (preview !== 'none') {
            snapWindow(win.id, preview);
            return;
          }

          if (mouseY <= 38) {
            snapWindow(win.id, 'maximize');
            return;
          } else if (mouseX <= 20) {
            if (mouseY <= topBarH + 65) snapWindow(win.id, 'top-left');
            else if (mouseY >= usableH - 45) snapWindow(win.id, 'bottom-left');
            else snapWindow(win.id, 'left');
            return;
          } else if (mouseX >= viewport.w - 20) {
            if (mouseY <= topBarH + 65) snapWindow(win.id, 'top-right');
            else if (mouseY >= usableH - 45) snapWindow(win.id, 'bottom-right');
            else snapWindow(win.id, 'right');
            return;
          }

          // Allow window to freely move partially outside left, bottom, and right edges
          // Keep titlebar below top bar (topBarH) and titlebar visible on screen (maxAllowedY)
          const currentW = win.width || 850;
          const minAllowedX = -(currentW - 80);
          const maxAllowedX = viewport.w - 80;
          const minAllowedY = topBarH;
          const maxAllowedY = viewport.h - 40;
          const clampedX = Math.max(minAllowedX, Math.min(maxAllowedX, d.x));
          const clampedY = Math.max(minAllowedY, Math.min(maxAllowedY, d.y));
          updatePosition(win.id, clampedX, clampedY);
        }}
        onResizeStop={(e, direction, ref, delta, position) => {
          if (!isFixedLayout) {
            const newW = parseInt(ref.style.width, 10);
            const newH = parseInt(ref.style.height, 10);
            updateSize(win.id, newW, newH);
            updatePosition(win.id, position.x, position.y);
          }
        }}
        minWidth={Math.min(420, viewport.w - 20)}
        minHeight={Math.min(280, viewport.h - 60)}
        onMouseDown={() => { focusWindow(win.id); bringToFront(win.id); }}
        onContextMenu={(e: any) => {
          e.preventDefault();
        }}
        className={`absolute window-shell select-none ${win.minimized ? 'pointer-events-none' : 'pointer-events-auto'}`}
        style={{ 
          top: 0,
          left: 0,
          margin: 0,
          zIndex: isFullScreen ? 1000001 : Math.max(win.zIndex || 100, 100),
          display: win.minimized ? 'none' : 'block'
        }}
      >
        <motion.div 
          onContextMenu={(e) => {
            e.preventDefault();
          }}
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.15, ease: 'easeOut' }}
          style={{ transform: 'translate3d(0, 0, 0)' }}
          className={`window-inner-frame relative w-full h-full flex flex-col min-w-0 min-h-0 backdrop-blur-3xl overflow-hidden transition-all duration-200 border ${
            isFullScreen
              ? 'rounded-none border-none'
              : isMaximized
              ? 'rounded-none border-x-0 border-b-0'
              : 'rounded-2xl'
          } ${
            isLight
              ? win.focused
                ? 'bg-white/95 border-black/15 shadow-[0_30px_80px_-15px_rgba(0,0,0,0.25)] text-slate-800 ring-1 ring-black/10'
                : 'bg-white/90 border-black/10 shadow-[0_15px_40px_rgba(0,0,0,0.15)] text-slate-700 opacity-95'
              : win.focused 
                ? 'bg-[#1e1e2e]/95 border-white/15 shadow-[0_30px_80px_-15px_rgba(0,0,0,0.7),0_0_0_1px_rgba(255,255,255,0.15)] ring-1 ring-white/10 text-gray-200' 
                : 'bg-[#1e1e2e]/90 border-white/[0.08] shadow-[0_15px_40px_rgba(0,0,0,0.5)] opacity-95 text-gray-300'
          }`}
        >
          {/* Titlebar - Drag Handle Always Active, double click restores fullscreen or maximizes */}
          <div 
            onDoubleClick={() => {
              if (win.fullscreen) {
                toggleFullscreen(win.id);
              } else if (isMaximized || isSnapped) {
                restoreToNormal(win.id, win.x, win.y);
              } else {
                maximizeWindow(win.id);
              }
            }}
            className={`window-titlebar h-10 border-b flex items-center px-4 shrink-0 select-none relative drag-handle cursor-move ${
              isLight ? 'bg-[#f1f5f9]/95 border-black/[0.08] text-slate-800' : 'bg-[#181825]/90 border-white/[0.08] text-gray-200'
            }`}
          >
          {/* Authentic macOS Traffic Lights */}
          <div 
            className="flex items-center space-x-2.5 mr-4 relative py-1 window-controls no-drag"
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onMouseEnter={() => setControlsHovered(true)}
            onMouseLeave={() => setControlsHovered(false)}
          >
            {/* Close */}
            <button 
              type="button"
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={async (e) => { 
                e.stopPropagation(); 
                if (win.appId === 'api') {
                  const dirtyTabs = useApiStore.getState().tabs.filter(t => t.isDirty);
                  if (dirtyTabs.length > 0) {
                    const ok = await appConfirm(
                      `API Studio has ${dirtyTabs.length} unsaved request tab(s).\n\nAre you sure you want to close API Studio and discard unsaved changes?`,
                      { title: 'Close API Studio', confirmText: 'Discard & Close', variant: 'warning' }
                    );
                    if (!ok) return;
                  }
                }
                closeWindow(win.id); 
              }} 
              className={`mac-traffic-light w-3.5 h-3.5 rounded-full flex items-center justify-center transition-all border border-black/20 shadow-sm cursor-pointer ${
                !win.focused && !controlsHovered 
                  ? 'bg-[#5a5a68]' 
                  : 'bg-[#FF5F56] hover:brightness-110 active:brightness-90 hover:scale-105'
              }`}
              title="Close (⌘W)"
            >
              <span className={`text-[10px] font-bold text-black/70 leading-none transition-opacity ${controlsHovered ? 'opacity-100' : 'opacity-0'}`}>
                ✕
              </span>
            </button>

            {/* Minimize */}
            <button 
              type="button"
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => { 
                e.stopPropagation(); 
                minimizeWindow(win.id); 
              }} 
              className={`mac-traffic-light w-3.5 h-3.5 rounded-full flex items-center justify-center transition-all border border-black/20 shadow-sm cursor-pointer ${
                !win.focused && !controlsHovered 
                  ? 'bg-[#5a5a68]' 
                  : 'bg-[#FFBD2E] hover:brightness-110 active:brightness-90 hover:scale-105'
              }`}
              title="Minimize (⌘M)"
            >
              <span className={`text-[11px] font-bold text-black/70 leading-none transition-opacity pb-0.5 ${controlsHovered ? 'opacity-100' : 'opacity-0'}`}>
                −
              </span>
            </button>

            {/* Maximize / Zoom & Snap Controls Menu Trigger */}
            <div 
              className="relative window-controls no-drag"
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseEnter={handleGreenButtonHoverEnter}
              onMouseLeave={handleGreenButtonHoverLeave}
            >
              <button 
                type="button"
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => { 
                  e.stopPropagation(); 
                  setShowSnapMenu(false);
                  maximizeWindow(win.id); 
                }} 
                className={`mac-traffic-light w-3.5 h-3.5 rounded-full flex items-center justify-center transition-all border border-black/20 shadow-sm cursor-pointer ${
                  !win.focused && !controlsHovered 
                    ? 'bg-[#5a5a68]' 
                    : 'bg-[#27C93F] hover:brightness-110 active:brightness-90 hover:scale-105'
                }`}
                title={isMaximized || isFullScreen ? "Click to Restore Window Size | Hover for Snap Options" : "Click to Maximize | Hover for Snap Options"}
              >
                <span className={`text-[9px] font-bold text-black/70 leading-none transition-opacity ${controlsHovered ? 'opacity-100' : 'opacity-0'}`}>
                  {isMaximized || isFullScreen ? '−' : '+'}
                </span>
              </button>

              {/* macOS Sonoma / Windows 11 Snap Assist Hover Menu */}
              <AnimatePresence>
                {showSnapMenu && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.95 }}
                    transition={{ duration: 0.15 }}
                    className="absolute left-0 top-6 z-[99999] w-64 bg-[#1e1e2e]/98 backdrop-blur-2xl border border-white/20 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.8)] p-3 text-white space-y-2.5 font-sans"
                    onMouseEnter={() => {
                      if (snapMenuTimeoutRef.current) clearTimeout(snapMenuTimeoutRef.current);
                      setShowSnapMenu(true);
                    }}
                    onMouseLeave={handleGreenButtonHoverLeave}
                  >
                    <div className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider px-1">
                      Snap & Split Window
                    </div>

                    {/* 1. Left / Right Half Split (50% / 50%) */}
                    <div className="space-y-1">
                      <div className="text-[11px] text-gray-300 font-medium px-1 flex items-center space-x-1.5">
                        <Columns className="w-3.5 h-3.5 text-blue-400" />
                        <span>Half Screen (2 Apps)</span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 p-1 bg-black/30 rounded-xl border border-white/5">
                        <button
                          onClick={() => { snapWindow(win.id, 'left'); setShowSnapMenu(false); }}
                          className="h-10 rounded-lg bg-white/5 hover:bg-blue-600/50 border border-white/10 hover:border-blue-400 flex flex-col items-center justify-center text-[10px] transition-all group"
                          title="Snap Left Half (50%)"
                        >
                          <div className="w-5 h-3 border border-white/40 rounded-sm flex">
                            <span className="w-1/2 h-full bg-blue-500 rounded-l-[1px]" />
                          </div>
                          <span className="text-[9px] mt-0.5 text-gray-300 group-hover:text-white">Left 50%</span>
                        </button>
                        <button
                          onClick={() => { snapWindow(win.id, 'right'); setShowSnapMenu(false); }}
                          className="h-10 rounded-lg bg-white/5 hover:bg-blue-600/50 border border-white/10 hover:border-blue-400 flex flex-col items-center justify-center text-[10px] transition-all group"
                          title="Snap Right Half (50%)"
                        >
                          <div className="w-5 h-3 border border-white/40 rounded-sm flex">
                            <span className="w-1/2 h-full" />
                            <span className="w-1/2 h-full bg-blue-500 rounded-r-[1px]" />
                          </div>
                          <span className="text-[9px] mt-0.5 text-gray-300 group-hover:text-white">Right 50%</span>
                        </button>
                      </div>
                    </div>

                    {/* 2. 4-Way Quarter Split (4 Simultaneous Apps) */}
                    <div className="space-y-1">
                      <div className="text-[11px] text-gray-300 font-medium px-1 flex items-center space-x-1.5">
                        <LayoutGrid className="w-3.5 h-3.5 text-purple-400" />
                        <span>Quarter Split (4 Apps)</span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 p-1 bg-black/30 rounded-xl border border-white/5">
                        <button
                          onClick={() => { snapWindow(win.id, 'top-left'); setShowSnapMenu(false); }}
                          className="h-9 rounded-lg bg-white/5 hover:bg-purple-600/50 border border-white/10 hover:border-purple-400 flex items-center justify-center space-x-1.5 text-[9px] text-gray-300 hover:text-white transition-all"
                        >
                          <span className="w-2.5 h-2.5 bg-purple-500 rounded-[2px]" />
                          <span>Top Left</span>
                        </button>
                        <button
                          onClick={() => { snapWindow(win.id, 'top-right'); setShowSnapMenu(false); }}
                          className="h-9 rounded-lg bg-white/5 hover:bg-purple-600/50 border border-white/10 hover:border-purple-400 flex items-center justify-center space-x-1.5 text-[9px] text-gray-300 hover:text-white transition-all"
                        >
                          <span className="w-2.5 h-2.5 bg-purple-500 rounded-[2px]" />
                          <span>Top Right</span>
                        </button>
                        <button
                          onClick={() => { snapWindow(win.id, 'bottom-left'); setShowSnapMenu(false); }}
                          className="h-9 rounded-lg bg-white/5 hover:bg-purple-600/50 border border-white/10 hover:border-purple-400 flex items-center justify-center space-x-1.5 text-[9px] text-gray-300 hover:text-white transition-all"
                        >
                          <span className="w-2.5 h-2.5 bg-purple-500 rounded-[2px]" />
                          <span>Bottom Left</span>
                        </button>
                        <button
                          onClick={() => { snapWindow(win.id, 'bottom-right'); setShowSnapMenu(false); }}
                          className="h-9 rounded-lg bg-white/5 hover:bg-purple-600/50 border border-white/10 hover:border-purple-400 flex items-center justify-center space-x-1.5 text-[9px] text-gray-300 hover:text-white transition-all"
                        >
                          <span className="w-2.5 h-2.5 bg-purple-500 rounded-[2px]" />
                          <span>Bottom Right</span>
                        </button>
                      </div>
                    </div>

                    {/* 3. Maximize & Full Screen */}
                    <div className="pt-1 border-t border-white/10 space-y-1">
                      <button
                        onClick={() => { maximizeWindow(win.id); setShowSnapMenu(false); }}
                        className="w-full py-1.5 px-2 rounded-lg hover:bg-white/10 text-left text-xs flex items-center justify-between text-gray-200 hover:text-white transition-colors"
                      >
                        <div className="flex items-center space-x-2">
                          <Maximize2 className="w-3.5 h-3.5 text-emerald-400" />
                          <span>{isMaximized ? 'Restore Window Size' : 'Maximize Workspace'}</span>
                        </div>
                        <span className="text-[10px] text-gray-400 font-mono">⌘F</span>
                      </button>

                      <button
                        onClick={() => { toggleFullscreen(win.id); setShowSnapMenu(false); }}
                        className="w-full py-1.5 px-2 rounded-lg hover:bg-white/10 text-left text-xs flex items-center justify-between text-gray-200 hover:text-white transition-colors"
                      >
                        <div className="flex items-center space-x-2">
                          <Monitor className="w-3.5 h-3.5 text-blue-400" />
                          <span>{isFullScreen ? 'Exit Full Screen' : 'Enter Full Screen'}</span>
                        </div>
                        <span className="text-[10px] text-gray-400 font-mono">F11</span>
                      </button>
                    </div>

                    {/* 4. Desktop-Wide Tiling & Cascading */}
                    <div className="pt-1 border-t border-white/10 space-y-1">
                      <div className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider px-1">
                        Arrange All Windows
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 p-1 bg-black/30 rounded-xl border border-white/5">
                        <button
                          onClick={() => { useWindowStore.getState().tileWindowsGrid(); setShowSnapMenu(false); }}
                          className="h-8 rounded-lg bg-white/5 hover:bg-emerald-600/50 border border-white/10 hover:border-emerald-400 flex items-center justify-center space-x-1.5 text-[9px] text-gray-300 hover:text-white transition-all cursor-pointer"
                          title="Tile all open windows into a 2D grid matrix"
                        >
                          <LayoutGrid className="w-3 h-3 text-emerald-400" />
                          <span>Tile Grid</span>
                        </button>
                        <button
                          onClick={() => { useWindowStore.getState().cascadeWindows(); setShowSnapMenu(false); }}
                          className="h-8 rounded-lg bg-white/5 hover:bg-amber-600/50 border border-white/10 hover:border-amber-400 flex items-center justify-center space-x-1.5 text-[9px] text-gray-300 hover:text-white transition-all cursor-pointer"
                          title="Cascade all windows diagonally across desktop"
                        >
                          <SplitSquareVertical className="w-3 h-3 text-amber-400" />
                          <span>Cascade</span>
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Window Title & Location Indicator */}
          <div className={`window-title-text flex-1 flex items-center justify-center space-x-1.5 font-medium text-xs tracking-tight truncate drop-shadow-sm select-none ${
            isLight ? 'text-slate-800 font-semibold' : 'text-gray-200'
          }`}>
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-location-pulse shrink-0" title="Active Server Process" />
            <span className="truncate">{win.title}</span>
            {isBusy && <RefreshCw className="w-3 h-3 text-blue-400 animate-spin ml-1 shrink-0" />}
          </div>

          {/* Window status indicators / Fullscreen button */}
          <div className="flex items-center space-x-1 window-controls no-drag" onMouseDown={(e) => e.stopPropagation()}>
            {isFullScreen && (
              <button
                type="button"
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFullscreen(win.id);
                }}
                className={`px-2 py-0.5 rounded text-[10px] flex items-center space-x-1 transition-colors cursor-pointer ${
                  isLight ? 'bg-slate-200 hover:bg-slate-300 text-slate-800' : 'bg-white/10 hover:bg-white/20 text-white'
                }`}
                title="Exit Full Screen (Esc / F11)"
              >
                <Minimize2 className="w-3 h-3" />
                <span>Exit Full Screen</span>
              </button>
            )}
            <div className="w-8" />
          </div>
        </div>

        {/* Content Area */}
        <div className={`window-content-canvas flex-1 min-w-0 min-h-0 overflow-auto relative ${
          isLight ? 'bg-white text-slate-900' : 'bg-[#181825]/90 text-gray-200'
        }`}>
          <WindowContext.Provider value={windowContextValue}>
            {children}
          </WindowContext.Provider>
        </div>

        {/* Modal Portal Container for Window-Scoped Popups / Dialogs */}
        <div 
          ref={setModalContainer}
          data-window-id={win.id}
          className="window-modal-portal-slot absolute top-10 inset-x-0 bottom-0 pointer-events-none z-50 overflow-hidden rounded-b-[inherit]"
        />
      </motion.div>
      </Rnd>
    </>
  );
}
