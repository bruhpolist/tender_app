import { CatalogPage } from './pages/CatalogPage'
import { useEffect } from 'react'
import { AppHeader } from './components/AppHeader'
import { TenderPage } from './features/tenders/components/TenderPage'
import { usePathname } from './hooks/usePathname'
import { useTheme } from './hooks/useTheme'
import { AuthPage } from './pages/AuthPage'
import { ProfilePage } from './pages/ProfilePage'
import { clearAuthToken, getAuthToken } from './services/authToken'
import { useGetMeQuery } from './services/tendersApi'
import { navigate } from './utils/navigation'

function App() {
  const pathname = usePathname()
  const token = getAuthToken()
  const { theme, setTheme } = useTheme()
  const isAuthPage = pathname === '/login' || pathname === '/register'
  const { data: user, isLoading, isError } = useGetMeQuery(undefined, {
    skip: !token,
  })

  useEffect(() => {
    if (!token && !isAuthPage) {
      navigate('/login')
    }
  }, [isAuthPage, token])

  useEffect(() => {
    if (token && isError) {
      clearAuthToken()
      navigate('/login')
    }
  }, [isError, token])

  useEffect(() => {
    if (token && user && isAuthPage) {
      navigate('/')
    }
  }, [isAuthPage, token, user])

  if (token && isLoading) {
    return (
      <>
        <AppHeader user={user} theme={theme} onThemeChange={setTheme} />
        <main className="text-muted flex min-h-[calc(100vh-64px)] items-center justify-center">
          Проверяем авторизацию...
        </main>
      </>
    )
  }

  return (
    <>
      <AppHeader user={user} theme={theme} onThemeChange={setTheme} />
      {pathname === '/register' && <AuthPage mode="register" />}
      {pathname === '/login' && <AuthPage mode="login" />}
      {pathname === '/profile' && user && <ProfilePage user={user} />}
      {pathname === '/' && user && <TenderPage user={user} />}
      {pathname === '/catalog' && user && <CatalogPage />}
    </>
  )
}

export default App
