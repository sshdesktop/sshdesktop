import React from 'react';
import WebAuthGate, { isWebAuthenticated, logoutWebSession } from '../shell/WebAuthGate';

export { isWebAuthenticated, logoutWebSession };

export interface WebLoginScreenProps {
  children?: React.ReactNode;
  onAuthenticated?: () => void;
}

/**
 * WebLoginScreen — Production Enterprise Web Authentication Gateway
 * Unifies the web desktop authentication layer with full support for
 * TOTP 2FA, SSO OIDC, 1-hour session timeout, and secure HttpOnly cookie persistence.
 */
export default function WebLoginScreen({ children, onAuthenticated }: WebLoginScreenProps) {
  const [authenticated, setAuthenticated] = React.useState(() => isWebAuthenticated());

  const handleAuthenticated = () => {
    setAuthenticated(true);
    onAuthenticated?.();
  };

  if (children && authenticated) {
    return <>{children}</>;
  }

  return <WebAuthGate onAuthenticated={handleAuthenticated} />;
}
