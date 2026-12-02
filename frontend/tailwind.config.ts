import type { Config } from 'tailwindcss';
import defaultTheme from 'tailwindcss/defaultTheme';

/**
 * AIoTLibTQB Design Tokens — single source of truth in src/styles/tokens.css.
 */
const config: Config = {
  content: [
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/features/**/*.{js,ts,jsx,tsx,mdx}',
    './src/config/**/*.{js,ts}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)', ...defaultTheme.fontFamily.sans],
        mono: ['var(--font-mono)', ...defaultTheme.fontFamily.mono],
      },
      colors: {
        page: 'var(--bg-page)',
        surface: 'var(--bg-surface)',
        'border-base': 'var(--border)',
        'border-input': 'var(--border-input)',
        ink: 'var(--text)',
        'ink-muted': 'var(--text-muted)',
        primary: {
          DEFAULT: 'var(--primary)',
          hover: 'var(--primary-hover)',
          soft: 'var(--primary-soft)',
        },
        status: {
          ok: 'var(--status-ok)',
          'ok-bg': 'var(--status-ok-bg)',
          warn: 'var(--status-warn)',
          'warn-bg': 'var(--status-warn-bg)',
          danger: 'var(--status-danger)',
          'danger-bg': 'var(--status-danger-bg)',
          empty: 'var(--status-empty)',
          'empty-bg': 'var(--status-empty-bg)',
        },
      },
      borderRadius: {
        none: '0px',
        badge: 'var(--radius-badge)',
        control: 'var(--radius-control)',
        surface: 'var(--radius-surface)',
        sm: 'var(--radius-badge)',
        DEFAULT: 'var(--radius-control)',
        md: 'var(--radius-control)',
        lg: 'var(--radius-surface)',
        full: '9999px',
      },
      boxShadow: {
        none: 'none',
        overlay: 'var(--shadow-overlay)',
      },
      fontSize: {
        caption: ['12px', { lineHeight: '16px' }],
        body: ['14px', { lineHeight: '20px' }],
        section: ['16px', { lineHeight: '24px' }],
        'page-title': ['20px', { lineHeight: '28px' }],
        kpi: ['28px', { lineHeight: '36px' }],
      },
      spacing: {
        sidebar: 'var(--sidebar-width)',
        topbar: 'var(--topbar-height)',
      },
    },
  },
  plugins: [],
};

export default config;
