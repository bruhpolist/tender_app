import { useEffect, useState } from 'react'

export type AppTheme = 'light' | 'dark' | 'rose'

const themeStorageKey = 'tender-board-theme'

function readStoredTheme(): AppTheme {
  if (typeof window === 'undefined') {
    return 'light'
  }

  const storedTheme = window.localStorage.getItem(themeStorageKey)
  if (storedTheme === 'light' || storedTheme === 'dark' || storedTheme === 'rose') {
    return storedTheme
  }

  return 'light'
}

export function useTheme() {
  const [theme, setTheme] = useState<AppTheme>(readStoredTheme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme === 'dark' ? 'dark' : 'light'
    window.localStorage.setItem(themeStorageKey, theme)
  }, [theme])

  return { theme, setTheme }
}
