import { MoonStar, Palette, SunMedium, UserCircle } from 'lucide-react'
import type { AppTheme } from '../hooks/useTheme'
import type { AuthUser } from '../types/tender'
import { navigate } from '../utils/navigation'

type AppHeaderProps = {
  user?: AuthUser
  theme: AppTheme
  onThemeChange: (theme: AppTheme) => void
}

const themeOptions: Array<{ value: AppTheme; label: string; icon: typeof SunMedium }> = [
  { value: 'light', label: 'Светлая тема', icon: SunMedium },
  { value: 'dark', label: 'Темная тема', icon: MoonStar },
  { value: 'rose', label: 'Цветная тема', icon: Palette },
]

export function AppHeader({ user, theme, onThemeChange }: AppHeaderProps) {
  return (
    <header className="app-header sticky top-0 z-40 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <button
          className="group flex items-center gap-3 text-left"
          type="button"
          onClick={() => navigate('/')}
        >
          <span className="logo-mark">
            <span className="logo-mark__dot" />
            <span className="logo-mark__text">TB</span>
          </span>
          <span className="min-w-0 hidden sm:block">
            <span className="logo-title block truncate">TenderBoard</span>
            <span className="logo-subtitle block truncate">workspace</span>
          </span>
        </button>

        <div className="flex items-center gap-2">
          {user && <nav aria-label="Разделы приложения" className="flex gap-3 text-sm sm:gap-5 sm:mr-4"><button type="button" onClick={() => navigate('/')}>Доска</button><button type="button" onClick={() => navigate('/catalog')}>Тендеры</button></nav>}
          <div className="theme-switcher" role="group" aria-label="Переключение темы">
            {themeOptions.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                className={theme === value ? 'theme-switcher__button is-active' : 'theme-switcher__button'}
                type="button"
                title={label}
                aria-label={label}
                aria-pressed={theme === value}
                onClick={() => onThemeChange(value)}
              >
                <Icon size={16} />
              </button>
            ))}
          </div>

          <button
            className="btn-icon inline-flex items-center gap-2 px-2.5 py-1.5"
            type="button"
            onClick={() => navigate(user ? '/profile' : '/login')}
            title={user ? 'Профиль' : 'Войти'}
          >
            <UserCircle size={22} />
            {user && <span className="hidden text-sm font-semibold sm:inline">{user.nickname}</span>}
          </button>
        </div>
      </div>
    </header>
  )
}
