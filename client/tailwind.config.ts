import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          900: 'rgb(var(--rgb-brand-900) / <alpha-value>)',
          800: 'rgb(var(--rgb-brand-800) / <alpha-value>)',
          700: 'rgb(var(--rgb-brand-700) / <alpha-value>)',
          600: 'rgb(var(--rgb-brand-600) / <alpha-value>)',
          500: 'rgb(var(--rgb-brand-500) / <alpha-value>)',
          100: 'rgb(var(--rgb-brand-100) / <alpha-value>)',
          50: 'rgb(var(--rgb-brand-50) / <alpha-value>)',
          DEFAULT: 'rgb(var(--rgb-brand-700) / <alpha-value>)',
          hover: 'rgb(var(--rgb-brand-800) / <alpha-value>)'
        },
        sand: {
          50: 'rgb(var(--rgb-sand-50) / <alpha-value>)',
          100: 'rgb(var(--rgb-sand-100) / <alpha-value>)',
          200: 'rgb(var(--rgb-sand-200) / <alpha-value>)'
        },
        ink: {
          900: 'rgb(var(--rgb-ink-900) / <alpha-value>)',
          800: 'rgb(var(--rgb-ink-800) / <alpha-value>)',
          700: 'rgb(var(--rgb-ink-700) / <alpha-value>)',
          600: 'rgb(var(--rgb-ink-600) / <alpha-value>)',
          500: 'rgb(var(--rgb-ink-500) / <alpha-value>)',
          400: 'rgb(var(--rgb-ink-400) / <alpha-value>)',
          300: 'rgb(var(--rgb-ink-300) / <alpha-value>)',
          DEFAULT: 'rgb(var(--rgb-ink-900) / <alpha-value>)'
        },
        amber: {
          600: 'rgb(var(--rgb-amber-600) / <alpha-value>)',
          50: 'rgb(var(--rgb-amber-50) / <alpha-value>)'
        },
        red: {
          600: 'rgb(var(--rgb-red-600) / <alpha-value>)',
          50: 'rgb(var(--rgb-red-50) / <alpha-value>)'
        },
        blue: {
          600: 'rgb(var(--rgb-blue-600) / <alpha-value>)',
          50: 'rgb(var(--rgb-blue-50) / <alpha-value>)'
        },
        clay: {
          DEFAULT: 'rgb(var(--rgb-clay) / <alpha-value>)',
          50: 'rgb(var(--rgb-clay-50) / <alpha-value>)',
          100: 'rgb(var(--rgb-clay-100) / <alpha-value>)'
        },
        canvas: 'var(--color-canvas)',
        surface: 'var(--color-surface)',
        elevated: 'var(--color-elevated)',
        muted: 'var(--color-muted)',
        danger: 'var(--color-danger)',
        border: 'var(--color-border)'
      },
      fontFamily: {
        sans: ['Inter', 'Noto Sans Devanagari', 'system-ui', 'sans-serif']
      },
      fontSize: {
        'display-lg': ['28px', { lineHeight: '36px', fontWeight: '700' }],
        'display-md': ['22px', { lineHeight: '30px', fontWeight: '700' }],
        'display-sm': ['18px', { lineHeight: '26px', fontWeight: '600' }],
        caption: ['12px', { lineHeight: '16px', fontWeight: '500' }]
      },
      borderRadius: {
        DEFAULT: '12px',
        card: '16px',
        chip: '999px'
      },
      boxShadow: {
        soft: '0 1px 2px 0 rgba(16, 32, 26, 0.05)',
        card: '0 8px 24px -4px rgba(31, 91, 58, 0.08), 0 2px 6px -1px rgba(16, 32, 26, 0.04)',
        cta: '0 4px 14px rgba(31, 91, 58, 0.18)'
      }
    }
  },
  plugins: []
} satisfies Config;
