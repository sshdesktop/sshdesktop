import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';

export interface PortalModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  children: React.ReactNode;
  backdropClassName?: string;
  className?: string;
  zIndex?: number;
}

/**
 * Universal Portal-based Modal Dialog Wrapper.
 * 
 * Attaches directly to document.body via React createPortal so it completely
 * escapes parent window CSS transforms (react-rnd translate, motion.div scale)
 * and overflow:hidden containers.
 * 
 * When application windows are small, resized, or minimized, dialogs wrapped
 * in PortalModal always render front-and-center on the desktop with full screen-wide
 * backdrop dimming, proper viewport centering, and responsive max-height scrolling.
 */
export const PortalModal: React.FC<PortalModalProps> = ({
  isOpen = true,
  onClose,
  children,
  backdropClassName = 'bg-black/60 backdrop-blur-sm',
  className = '',
  zIndex = 999999,
}) => {
  useEffect(() => {
    if (!isOpen || !onClose) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={`fixed inset-0 ${backdropClassName} flex items-center justify-center p-4 animate-in fade-in duration-150 select-auto pointer-events-auto ${className}`}
      style={{ zIndex }}
      onClick={onClose}
    >
      <div 
        className="max-h-[94vh] max-w-[96vw] overflow-y-auto flex flex-col pointer-events-auto scrollbar-thin"
        onClick={e => e.stopPropagation()}
      >
        {children}
      </div>
    </div>,
    document.body
  );
};
export default PortalModal;
