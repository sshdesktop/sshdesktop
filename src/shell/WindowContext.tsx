import React, { createContext, useContext } from 'react';

export interface WindowContextType {
  windowId: string;
  appId: string;
  serverId?: string;
  isServerActive?: boolean;
  isFocused: boolean;
  modalContainer: HTMLElement | null;
  focusWindow?: () => void;
  bringToFront?: () => void;
}

export const WindowContext = createContext<WindowContextType | null>(null);

export const useWindowContext = () => useContext(WindowContext);
