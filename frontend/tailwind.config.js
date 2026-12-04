module.exports = {
  content: ['./app/**/*.{js,jsx}', './components/**/*.{js,jsx}'],
  theme: { extend: {
    colors: { ink: '#16120e', paper: '#f5efe4', brand: { 50: '#fff3ea', 100: '#ffe3cc', 500: '#e8590c', 600: '#c2410c', 700: '#9a3412' } },
    fontFamily: { display: ['"Iowan Old Style"', '"Palatino Linotype"', 'Palatino', 'Georgia', 'serif'], mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'] },
    keyframes: { rise: { from: { opacity: 0, transform: 'translateY(6px)' }, to: { opacity: 1, transform: 'none' } }, pulseRing: { '0%': { boxShadow: '0 0 0 0 rgba(232,89,12,.5)' }, '100%': { boxShadow: '0 0 0 10px rgba(232,89,12,0)' } } },
    animation: { rise: 'rise .35s ease-out both', ring: 'pulseRing 1.4s ease-out infinite' },
  } },
  plugins: [],
};