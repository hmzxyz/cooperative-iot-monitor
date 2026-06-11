export default function ThemeToggle({ theme, onToggle }) {
  const isLight = theme === 'light';

  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={onToggle}
      aria-label={isLight ? 'Switch to dark mode' : 'Switch to light mode'}
      title={isLight ? 'Dark mode' : 'Light mode'}
    >
      <span className="theme-toggle__icon" aria-hidden="true">{isLight ? 'D' : 'L'}</span>
      <span className="theme-toggle__label">{isLight ? 'Dark' : 'Light'}</span>
    </button>
  );
}
