import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Search, X, Pin, PinOff, ExternalLink, PlusSquare, Info } from 'lucide-react';
import { useWindowManager } from '../lib/hooks/useWindowManager';
import { useSettingsStore, useWindowStore } from '../lib/store';
import {
  ALL_SHELL_APPS,
  filterLauncherApps,
  getAdjacentNavIndex,
  ShellAppMeta
} from './dock-utils';
import { PortalContextMenu } from '../components/PortalContextMenu';

export default function AppLauncher({ onClose }: { onClose: () => void }) {
  const { openApp } = useWindowManager();
  const { pinnedApps, togglePinApp } = useSettingsStore();
  const windows = useWindowStore(s => s.windows);
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [focusedIndex, setFocusedIndex] = useState(0);

  // Right-click context menu state
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    app: ShellAppMeta;
  } | null>(null);

  const categories = ['All', 'Core', 'System', 'DevOps', 'Network', 'Security', 'Data', 'Utility'];

  const filtered = filterLauncherApps(ALL_SHELL_APPS, query, selectedCategory);

  // Reset keyboard focus to the first item whenever filter changes
  useEffect(() => {
    setFocusedIndex(0);
  }, [query, selectedCategory]);

  // Global 2D Keyboard Navigation (Arrow Keys, Enter, Escape)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      if (filtered.length === 0) return;

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setFocusedIndex(i => getAdjacentNavIndex(i, 'right', filtered.length, 6));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setFocusedIndex(i => getAdjacentNavIndex(i, 'left', filtered.length, 6));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIndex(i => getAdjacentNavIndex(i, 'down', filtered.length, 6));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIndex(i => getAdjacentNavIndex(i, 'up', filtered.length, 6));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const target = filtered[focusedIndex] || filtered[0];
        if (target) {
          openApp(target.id, target.label);
          onClose();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [filtered, focusedIndex, onClose, openApp]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[1000000] bg-black/75 backdrop-blur-3xl flex flex-col items-center pt-14 pb-12 px-6 overflow-y-auto select-none"
      onClick={onClose}
    >
      {/* Top Search Bar & Category Pills */}
      <div className="w-full max-w-xl flex flex-col items-center space-y-4 mb-10" onClick={e => e.stopPropagation()}>
        <div className="relative w-full">
          <Search className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            autoFocus
            type="text"
            placeholder="Search Launchpad (e.g. Terminal, Files, Docker)... Press Enter to open"
            value={query}
            onChange={e => setQuery(e.target.value)}
            className="w-full pl-12 pr-10 py-3.5 rounded-2xl bg-white/10 border border-white/20 text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm backdrop-blur-2xl shadow-[0_15px_40px_rgba(0,0,0,0.5)] transition-all"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Category Pills */}
        <div className="flex items-center space-x-1.5 overflow-x-auto max-w-full pb-1 scrollbar-none">
          {categories.map(cat => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${
                selectedCategory === cat
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'bg-white/5 text-gray-400 hover:text-white hover:bg-white/10'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Applications Grid with authentic macOS 3D squircle tiles & Keyboard Navigation */}
      <div
        className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-8 max-w-5xl w-full"
        onClick={e => e.stopPropagation()}
      >
        {filtered.map((app, index) => {
          const Icon = app.icon;
          const isKeyboardFocused = index === focusedIndex;

          return (
            <motion.div
              key={app.id}
              whileHover={{ scale: 1.08, y: -6 }}
              whileTap={{ scale: 0.95 }}
              animate={isKeyboardFocused ? { scale: 1.05, y: -4 } : { scale: 1, y: 0 }}
              className="flex flex-col items-center space-y-2.5 cursor-pointer group"
              onClick={() => {
                openApp(app.id, app.label);
                onClose();
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setContextMenu({
                  x: e.clientX,
                  y: e.clientY,
                  app,
                });
              }}
              onMouseEnter={() => setFocusedIndex(index)}
            >
              <div
                className={`relative w-20 h-20 rounded-[22px] bg-gradient-to-br ${app.tileBg} border flex items-center justify-center transition-all overflow-hidden ${
                  isKeyboardFocused
                    ? 'border-blue-400 ring-2 ring-blue-400 ring-offset-2 ring-offset-black/60 shadow-[0_16px_36px_rgba(59,130,246,0.5)]'
                    : 'border-white/25 shadow-[0_12px_28px_rgba(0,0,0,0.6)] group-hover:shadow-[0_16px_36px_rgba(59,130,246,0.35)]'
                }`}
              >
                {/* Specular sheen reflection overlay */}
                <div className="absolute inset-0 bg-gradient-to-b from-white/25 via-transparent to-transparent pointer-events-none" />
                <Icon className="w-10 h-10 text-white drop-shadow-md transition-transform group-hover:scale-110" />
              </div>
              <span className={`text-xs font-medium text-center line-clamp-1 drop-shadow-md transition-colors ${
                isKeyboardFocused ? 'text-white font-semibold' : 'text-gray-200 group-hover:text-white'
              }`}>
                {app.label}
              </span>
            </motion.div>
          );
        })}
      </div>

      {filtered.length === 0 && (
        <div className="text-gray-400 text-sm mt-16 font-medium">No applications found matching "{query}"</div>
      )}

      {/* App Launcher Right-Click Context Menu */}
      {contextMenu && (() => {
        const isPinned = pinnedApps.includes(contextMenu.app.id);
        const appWindows = windows.filter(w => w.appId === contextMenu.app.id);
        const openCount = appWindows.length;

        return (
          <PortalContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            onClose={() => setContextMenu(null)}
            className="w-56 bg-[#181825]/95 backdrop-blur-2xl border border-white/15 rounded-xl shadow-2xl py-1.5 text-xs text-gray-200 select-none z-[100000]"
          >
            <div className="px-3 py-1.5 font-semibold text-white border-b border-white/10 mb-1 flex items-center justify-between">
              <span className="truncate">{contextMenu.app.label}</span>
              <span className="text-[10px] text-blue-400 font-mono bg-blue-500/15 px-1.5 py-0.5 rounded-full border border-blue-500/30">
                {contextMenu.app.category}
              </span>
            </div>

            <button
              onClick={() => {
                openApp(contextMenu.app.id, contextMenu.app.label);
                setContextMenu(null);
                onClose();
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
              <span>Open Application</span>
            </button>

            <button
              onClick={() => {
                const nextTitle = openCount > 0
                  ? `${contextMenu.app.label} (${openCount + 1})`
                  : contextMenu.app.label;
                openApp(contextMenu.app.id, nextTitle);
                setContextMenu(null);
                onClose();
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
            >
              <PlusSquare className="w-3.5 h-3.5 text-cyan-400" />
              <span>Open in New Window</span>
            </button>

            <div className="my-1 border-t border-white/10" />

            {/* Pin / Unpin Action */}
            <button
              onClick={() => {
                togglePinApp(contextMenu.app.id);
                setContextMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
            >
              {isPinned ? (
                <>
                  <PinOff className="w-3.5 h-3.5 text-amber-400" />
                  <span>Unpin from Start Bar / Dock</span>
                </>
              ) : (
                <>
                  <Pin className="w-3.5 h-3.5 text-blue-400" />
                  <span>Pin to Start Bar / Dock</span>
                </>
              )}
            </button>

            {/* Metadata Footer */}
            <div className="mt-1 px-3 py-1 border-t border-white/10 text-[10px] text-gray-400 flex items-center justify-between">
              <span className="flex items-center gap-1">
                <Info className="w-3 h-3 text-gray-500" />
                Status:
              </span>
              <span className={openCount > 0 ? 'text-emerald-400 font-semibold' : 'text-gray-400'}>
                {openCount > 0 ? `${openCount} Running` : 'Idle'}
              </span>
            </div>
          </PortalContextMenu>
        );
      })()}
    </motion.div>
  );
}
