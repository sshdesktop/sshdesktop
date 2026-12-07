import React, { useEffect, useContext, useRef } from 'react';
import { createPortal } from 'react-dom';
import { WindowContext } from '../shell/WindowContext';

export interface PortalModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  children: React.ReactNode;
  backdropClassName?: string;
  className?: string;
  contentClassName?: string;
  zIndex?: number;
  /**
   * If true, forces the modal to portal directly to document.body desktop-wide,
   * regardless of whether it's rendered inside an application window.
   * Useful for Desktop Lock screen, System Disconnect alerts, Desktop wallpaper selector, etc.
   * Default is false (scoped to the window).
   */
  globalDesktop?: boolean;
}

/**
 * Enterprise Window-Scoped Portal Modal Wrapper.
 * 
 * When rendered within an application window, it portals cleanly into that window's
 * dedicated modal container (`window-modal-portal-slot`). This prevents the dialog from:
 * 1. Creating a full-desktop click-capturing shield that blocks all other open applications.
 * 2. Dimming windows other than the application that triggered the dialog.
 * 3. Becoming detached from the window when the window is dragged, minimized, or stacked.
 * 
 * Users can freely multi-task (interact with Terminal, Code Editor, Browser, etc.)
 * even while another window has an active dialog (e.g. file extraction, deletion, docker inspect).
 * Clicking anywhere on this window's dialog brings the window to the front.
 * 
 * When rendered outside a window (or with `globalDesktop: true`), it portals to `document.body`
 * for true desktop-wide system alerts.
 */
export const PortalModal: React.FC<PortalModalProps> = ({
  isOpen = true,
  onClose,
  children,
  backdropClassName = 'bg-black/60 backdrop-blur-sm',
  className = '',
  contentClassName,
  zIndex,
  globalDesktop = false,
}) => {
  const windowContext = useContext(WindowContext);
  const mouseDownOnBackdropRef = useRef(false);

  // If inside an application window and not explicitly globalDesktop, scope to that window
  const isWindow = Boolean(windowContext && !globalDesktop);
  const targetContainer = isWindow
    ? windowContext?.modalContainer
    : (typeof document !== 'undefined' ? document.body : null);

  useEffect(() => {
    if (!isOpen || !onClose) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // If window-scoped, only dismiss if this window is currently focused
        if (isWindow && windowContext && !windowContext.isFocused) {
          return;
        }
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose, isWindow, windowContext]);

  // If window-scoped but container not yet mounted, wait for next tick
  if (!isOpen || !targetContainer) return null;

  const effectiveZIndex = zIndex ?? (isWindow ? 50 : 1000040);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      data-no-drag="true"
      className={`no-drag ${
        isWindow 
          ? 'absolute inset-0 rounded-[inherit] overflow-hidden' 
          : 'fixed inset-0'
      } ${backdropClassName} flex items-center justify-center p-3 sm:p-4 select-auto pointer-events-auto transition-all duration-150 animate-in fade-in ${className}`}
      style={{ zIndex: effectiveZIndex }}
      onMouseDown={(e) => {
        mouseDownOnBackdropRef.current = e.target === e.currentTarget;
        // Only focus/bringToFront if window is not already focused so clicking modal buttons never re-renders between mousedown and click
        if (isWindow && windowContext && !windowContext.isFocused) {
          windowContext.bringToFront?.();
          windowContext.focusWindow?.();
        }
      }}
      onClick={(e) => {
        const startedOnBackdrop = mouseDownOnBackdropRef.current;
        mouseDownOnBackdropRef.current = false;
        if (startedOnBackdrop && e.target === e.currentTarget && onClose) {
          onClose();
        }
      }}
    >
      <div 
        data-no-drag="true"
        className={`no-drag ${
          contentClassName
            ? contentClassName
            : isWindow
            ? 'max-h-[96%] max-w-[96%] w-auto'
            : 'max-h-[94vh] max-w-[96vw]'
        } overflow-y-auto flex flex-col pointer-events-auto scrollbar-thin [&>*]:!max-w-full`}
        onMouseDown={(e) => {
          mouseDownOnBackdropRef.current = false;
          e.stopPropagation();
          if (isWindow && windowContext && !windowContext.isFocused) {
            windowContext.bringToFront?.();
            windowContext.focusWindow?.();
          }
        }}
        onClick={e => e.stopPropagation()}
      >
        {children}
      </div>
    </div>,
    targetContainer
  );
};

export default PortalModal;
