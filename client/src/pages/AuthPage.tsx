import { useState } from 'react'
import { Eye, EyeOff, Loader2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { setAuthToken } from '../services/authToken'
import { useLoginMutation, useRegisterMutation } from '../services/tendersApi'
import { navigate } from '../utils/navigation'

type AuthPageProps = {
  mode: 'login' | 'register'
}

type AuthFormValues = {
  email: string
  password: string
}

export function AuthPage({ mode }: AuthPageProps) {
  const [showPassword, setShowPassword] = useState(false)
  const [login, loginState] = useLoginMutation()
  const [registerUser, registerState] = useRegisterMutation()
  const isLoading = loginState.isLoading || registerState.isLoading
  const {
    formState: { errors, isSubmitted },
    handleSubmit,
    register,
    setError,
  } = useForm<AuthFormValues>({
    mode: 'onSubmit',
    reValidateMode: 'onChange',
    defaultValues: {
      email: '',
      password: '',
    },
  })

  const onSubmit = async (values: AuthFormValues) => {
    try {
      const response =
        mode === 'login'
          ? await login(values).unwrap()
          : await registerUser(values).unwrap()

      setAuthToken(response.token)
      navigate('/')
    } catch (error) {
      const status =
        typeof error === 'object' && error && 'status' in error
          ? Number((error as { status?: unknown }).status)
          : null

      if (mode === 'register' && status === 409) {
        setError('root', { message: 'Эта почта уже зарегистрирована.' })
        return
      }

      if (mode === 'login' && status === 401) {
        setError('root', { message: 'Неверная почта или пароль.' })
        return
      }

      setError('root', {
        message:
          mode === 'login'
            ? 'Не удалось войти. Проверьте соединение и данные.'
            : 'Не удалось зарегистрироваться. Проверьте соединение и данные.',
      })
    }
  }

  return (
    <main className="mx-auto flex min-h-[calc(100vh-64px)] w-full max-w-md items-center px-4 py-8">
      <form className="surface-card-strong w-full rounded-[1.4rem] p-5" onSubmit={handleSubmit(onSubmit)} noValidate>
        <h1 className="text-primary text-2xl font-semibold">
          {mode === 'login' ? 'Авторизация' : 'Регистрация'}
        </h1>
        <p className="text-secondary mt-2 text-sm">
          {mode === 'login'
            ? 'Войдите, чтобы добавлять закладки и комментарии.'
            : 'Создайте аккаунт для работы с закладками и комментариями.'}
        </p>

        <div className="mt-5 space-y-4">
          <label className="block">
            <span className="text-secondary mb-1 block text-sm font-semibold">Почта</span>
            <input
              className="input"
              type="email"
              aria-invalid={Boolean(errors.email)}
              {...register('email', {
                required: 'Укажите почту.',
                pattern: {
                  value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                  message: 'Введите корректную почту, например name@example.com.',
                },
              })}
            />
            <p className="min-h-5 pt-1 text-xs font-semibold text-red-600">
              {isSubmitted ? errors.email?.message : ''}
            </p>
          </label>

          <label className="block">
            <span className="text-secondary mb-1 block text-sm font-semibold">Пароль</span>
            <div className="relative">
              <input
                className="input pr-11"
                type={showPassword ? 'text' : 'password'}
                aria-invalid={Boolean(errors.password)}
                {...register('password', {
                  required: 'Укажите пароль.',
                  minLength: {
                    value: 3,
                    message: 'Пароль должен быть не короче 3 символов.',
                  },
                })}
              />
              <button
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-[color:var(--text-soft)] transition hover:text-[color:var(--accent)]"
                type="button"
                onClick={() => setShowPassword((current) => !current)}
                aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <p className="min-h-5 pt-1 text-xs font-semibold text-red-600">
              {isSubmitted ? errors.password?.message : ''}
            </p>
          </label>
        </div>

        {errors.root?.message && (
          <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-600">
            {errors.root.message}
          </p>
        )}

        <button
          className="btn-primary mt-5 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-60"
          type="submit"
          disabled={isLoading}
        >
          {isLoading && <Loader2 className="animate-spin" size={17} />}
          {mode === 'login' ? 'Войти' : 'Зарегистрироваться'}
        </button>

        <button
          className="mt-4 w-full text-sm font-semibold"
          style={{ color: 'var(--accent)' }}
          type="button"
          onClick={() => navigate(mode === 'login' ? '/register' : '/login')}
        >
          {mode === 'login' ? 'Нет аккаунта? Зарегистрироваться' : 'Уже есть аккаунт? Войти'}
        </button>
      </form>
    </main>
  )
}
