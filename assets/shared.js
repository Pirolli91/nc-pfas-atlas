(function () {
  'use strict'
  const usd = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 2})
  const decimal = new Intl.NumberFormat('en-US', {maximumFractionDigits: 3})
  const calendar = new Intl.DateTimeFormat('en-US', {timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric'})
  const entities = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}
  const numeric = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
  window.Tosson = Object.freeze({
    esc(value) { return String(value ?? '').replace(/[&<>"']/g, ch => entities[ch]) },
    money(value) { return numeric(value) ? usd.format(Number(value)) : '—' },
    number(value) { return numeric(value) ? decimal.format(Number(value)) : '—' },
    date(value) {
      if (!value) return '—'
      const day = new Date(String(value).slice(0, 10) + 'T12:00:00Z')
      return Number.isNaN(day.getTime()) ? '—' : calendar.format(day)
    }
  })
})()
