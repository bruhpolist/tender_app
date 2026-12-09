export const formatCurrency = (value: number, currency: 'RUB' | 'BYN' = 'RUB') =>
  new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(value)

export const formatDate = (value: string) =>
  value ? new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${value}T00:00:00`)) : 'Не указан'

export const toNumber = (value: string) =>
  Number(value.replace(/\s/g, '').replace(',', '.')) || 0
