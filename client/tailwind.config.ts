import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          900: '#0F3D26',
          800: '#14492E',
          700: '#1F5B3A',
          600: '#276E47',
          500: '#2E7D51',
          100: '#DCEBE1',
          50: '#EEF6F0',
          DEFAULT: '#1F5B3A',
          hover: '#14492E'
        },
        sand: {
          50: '#FAF8F3',
          100: '#F4EFE6',
          200: '#E8E0D2'
        },
        ink: {
          900: '#10201A',
          800: '#1D2D26',
          700: '#2C3A33',
          600: '#405048',
          500: '#55655C',
          400: '#6F7F77',
          300: '#8A9990',
          DEFAULT: '#10201A'
        },
        amber: {
          600: '#B45309',
          50: '#FEF6E7'
        },
        red: {
          600: '#B42318',
          50: '#FEF3F2'
        },
        blue: {
          600: '#1D4ED8',
          50: '#EFF4FF'
        },
        clay: {
          DEFAULT: '#A8492B',
          50: '#FDF3EF',
          100: '#F8DFD6'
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
