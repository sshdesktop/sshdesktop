export interface TerminalThemeConfig {
  id: string;
  name: string;
  dotColor: string;
  background: string;
  foreground: string;
  cursor: string;
  cursorAccent: string;
  selectionBackground: string;
  black: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  white: string;
  brightBlack: string;
  brightRed: string;
  brightGreen: string;
  brightYellow: string;
  brightBlue: string;
  brightMagenta: string;
  brightCyan: string;
  brightWhite: string;
}

export const TERMINAL_THEMES: TerminalThemeConfig[] = [
  {
    id: 'tokyo-night',
    name: 'Tokyo Night Vivid',
    dotColor: '#7aa2f7',
    background: '#13141f',
    foreground: '#d5dcfe',
    cursor: '#7aa2f7',
    cursorAccent: '#13141f',
    selectionBackground: 'rgba(122, 162, 247, 0.35)',
    black: '#1f2335',
    red: '#f7768e',
    green: '#41e998',
    yellow: '#ffca5b',
    blue: '#7aa2f7',
    magenta: '#bb9af7',
    cyan: '#2ac3de',
    white: '#c0caf5',
    brightBlack: '#565f89',
    brightRed: '#ff7b72',
    brightGreen: '#73fadc',
    brightYellow: '#ffea79',
    brightBlue: '#89ddff',
    brightMagenta: '#d19eff',
    brightCyan: '#7dcfff',
    brightWhite: '#ffffff',
  },
  {
    id: 'cyberpunk-neon',
    name: 'Cyberpunk Neon',
    dotColor: '#00f5ff',
    background: '#0d0f18',
    foreground: '#f8fafc',
    cursor: '#00f5ff',
    cursorAccent: '#0d0f18',
    selectionBackground: 'rgba(0, 245, 255, 0.3)',
    black: '#1e2030',
    red: '#ff5370',
    green: '#22c55e',
    yellow: '#fbbf24',
    blue: '#3b82f6',
    magenta: '#d946ef',
    cyan: '#06b6d4',
    white: '#e2e8f0',
    brightBlack: '#64748b',
    brightRed: '#ff6e88',
    brightGreen: '#4ade80',
    brightYellow: '#fde047',
    brightBlue: '#60a5fa',
    brightMagenta: '#f472b6',
    brightCyan: '#22d3ee',
    brightWhite: '#ffffff',
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    dotColor: '#a6e3a1',
    background: '#181825',
    foreground: '#cdd6f4',
    cursor: '#f5e0dc',
    cursorAccent: '#181825',
    selectionBackground: 'rgba(137, 180, 250, 0.3)',
    black: '#313244',
    red: '#f38ba8',
    green: '#a6e3a1',
    yellow: '#f9e2af',
    blue: '#89b4fa',
    magenta: '#cba6f7',
    cyan: '#94e2d5',
    white: '#bac2de',
    brightBlack: '#585b70',
    brightRed: '#eba0ac',
    brightGreen: '#b5e8b0',
    brightYellow: '#fae3b0',
    brightBlue: '#96cdfb',
    brightMagenta: '#f5c2e7',
    brightCyan: '#89dceb',
    brightWhite: '#ffffff',
  },
  {
    id: 'one-dark',
    name: 'One Dark Vivid',
    dotColor: '#61afef',
    background: '#1e222a',
    foreground: '#abb2bf',
    cursor: '#528bff',
    cursorAccent: '#1e222a',
    selectionBackground: 'rgba(62, 68, 82, 0.8)',
    black: '#282c34',
    red: '#e06c75',
    green: '#98c379',
    yellow: '#e5c07b',
    blue: '#61afef',
    magenta: '#c678dd',
    cyan: '#56b6c2',
    white: '#abb2bf',
    brightBlack: '#5c6370',
    brightRed: '#be5046',
    brightGreen: '#b1e08e',
    brightYellow: '#ebcb8b',
    brightBlue: '#73baff',
    brightMagenta: '#d68ff6',
    brightCyan: '#6cdad1',
    brightWhite: '#ffffff',
  },
  {
    id: 'monokai-pro',
    name: 'Monokai Pro',
    dotColor: '#ffd866',
    background: '#19181a',
    foreground: '#fcfcfa',
    cursor: '#ffd866',
    cursorAccent: '#19181a',
    selectionBackground: 'rgba(255, 216, 102, 0.25)',
    black: '#2d2a2e',
    red: '#ff6188',
    green: '#a9dc76',
    yellow: '#ffd866',
    blue: '#78dce8',
    magenta: '#ab9df2',
    cyan: '#78dce8',
    white: '#fcfcfa',
    brightBlack: '#727072',
    brightRed: '#ff7b9b',
    brightGreen: '#b9e68a',
    brightYellow: '#ffe085',
    brightBlue: '#90e4ee',
    brightMagenta: '#beaff7',
    brightCyan: '#90e4ee',
    brightWhite: '#ffffff',
  },
];
