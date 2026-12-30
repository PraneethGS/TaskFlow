export const dateKey = (value) => value ? String(value).slice(0, 10) : ''

export const formatDate = (value) => {
  const key = dateKey(value)
  return key
    ? new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${key}T00:00:00Z`))
    : '—'
}

export const isOverdue = (task, today = new Date().toISOString().slice(0, 10)) =>
  Boolean(task.dueDate) && task.status !== 'Completed' && dateKey(task.dueDate) < today
