const tokenKey = 'tender_app_token'

export function getAuthToken() {
  return localStorage.getItem(tokenKey)
}

export function setAuthToken(token: string) {
  localStorage.setItem(tokenKey, token)
}

export function clearAuthToken() {
  localStorage.removeItem(tokenKey)
}
