const apiBaseUrl = import.meta.env.VITE_API_URL?.trim() ?? ''

export const apiUrl = (path: string) => {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`

  if (!apiBaseUrl) {
    return normalizedPath
  }

  const base = apiBaseUrl.endsWith('/') ? apiBaseUrl : `${apiBaseUrl}/`
  return new URL(normalizedPath, base).toString()
}

export const apiBase = apiBaseUrl
