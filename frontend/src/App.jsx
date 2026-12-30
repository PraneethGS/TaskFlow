import { useCallback, useEffect, useRef, useState } from 'react'
import { BrowserRouter, Navigate, NavLink, Route, Routes, useNavigate } from 'react-router-dom'
import axios from 'axios'
import toast, { Toaster } from 'react-hot-toast'
import { Activity, ArrowUpRight, BarChart3, Check, CheckCircle2, ChevronDown, CircleHelp, ClipboardList, Clock3, Command, Filter, LayoutDashboard, LogOut, Menu, Plus, Search, Settings2, ShieldCheck, Sparkles, Trash2, X } from 'lucide-react'
import './App.css'
import { dateKey, formatDate, isOverdue } from './taskDates.js'

const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api' })
api.interceptors.request.use((config) => { const token = localStorage.getItem('taskflow_token'); if (token) config.headers.Authorization = `Bearer ${token}`; return config })
api.interceptors.response.use((response) => response, (error) => { if (error.response?.status === 401 && localStorage.getItem('taskflow_token')) { localStorage.removeItem('taskflow_token'); localStorage.removeItem('taskflow_user'); window.dispatchEvent(new Event('taskflow:logout')) } return Promise.reject(error) })
const statuses = ['Pending', 'In Progress', 'Completed']; const priorities = ['Low', 'Medium', 'High']
function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [sessionReady, setSessionReady] = useState(() => !localStorage.getItem('taskflow_token'))
  useEffect(() => {
    let active = true
    const clear = () => { localStorage.removeItem('taskflow_token'); localStorage.removeItem('taskflow_user'); setUser(null) }
    const onLogout = () => setUser(null)
    window.addEventListener('taskflow:logout', onLogout)

    const token = localStorage.getItem('taskflow_token')
    if (!token) {
      localStorage.removeItem('taskflow_user')
    } else {
      api.get('/auth/me')
        .then(({ data }) => {
          if (!active) return
          setUser(data.user)
          localStorage.setItem('taskflow_user', JSON.stringify(data.user))
        })
        .catch(() => { if (active) clear() })
        .finally(() => { if (active) setSessionReady(true) })
    }

    return () => { active = false; window.removeEventListener('taskflow:logout', onLogout) }
  }, [])
  const signIn = (data) => { localStorage.setItem('taskflow_token', data.token); localStorage.setItem('taskflow_user', JSON.stringify(data.user)); setUser(data.user) }
  const signOut = async () => {
    const token = localStorage.getItem('taskflow_token')
    localStorage.removeItem('taskflow_token')
    localStorage.removeItem('taskflow_user')
    setUser(null)
    if (token) {
      try { await api.post('/auth/logout', null, { headers: { Authorization: `Bearer ${token}` } }) }
      catch { toast.error('Signed out here, but the session could not be revoked on the server') }
    }
  }
  return <AuthContext.Provider value={{ user, sessionReady, signIn, signOut }}>{children}</AuthContext.Provider>
}
import { createContext, useContext } from 'react'
const AuthContext = createContext(null); const useAuth = () => useContext(AuthContext)
function Protected({ children }) { const { user, sessionReady } = useAuth(); if (!sessionReady) return null; return user ? children : <Navigate to="/login" replace /> }

function AuthPage({ register = false }) {
  const [form, setForm] = useState({ name: '', email: '', password: '' }); const [busy, setBusy] = useState(false); const { signIn } = useAuth(); const navigate = useNavigate()
  const submit = async (event) => { event.preventDefault(); setBusy(true); try { const { data } = await api.post(`/auth/${register ? 'register' : 'login'}`, form); signIn(data); toast.success(register ? 'Your workspace is ready' : 'Welcome back'); navigate('/') } catch (error) { toast.error(error.response?.data?.errors?.[0]?.message || error.response?.data?.message || 'Could not connect to TaskFlow API') } finally { setBusy(false) } }
  return <main className="auth-shell"><div className="auth-brand"><Brand /></div><section className="auth-card"><div className="auth-icon"><Command size={21} /></div><p className="eyebrow">YOUR WORK, IN FLOW</p><h1>{register ? 'Create your account' : 'Welcome back'}</h1><p className="auth-sub">{register ? 'A calmer way to keep your team moving.' : 'Sign in to pick up right where you left off.'}</p><form onSubmit={submit} className="auth-form">{register && <label>Full name<input autoComplete="name" placeholder="Alex Morgan" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required minLength="2" /></label>}<label>Email address<input type="email" autoComplete="email" placeholder="you@company.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label><label>Password<input type="password" autoComplete={register ? 'new-password' : 'current-password'} placeholder="At least 8 characters" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength="8" /></label><button className="button button-primary auth-submit" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'} <ArrowUpRight size={16} /></button></form><p className="auth-switch">{register ? 'Already have an account?' : 'New to TaskFlow?'} <NavLink to={register ? '/login' : '/register'}>{register ? 'Sign in' : 'Create an account'}</NavLink></p></section><div className="auth-foot"><span><ShieldCheck size={14} /> Your workspace is private and secure</span><span>© 2025 TaskFlow</span></div></main>
}

function Brand() { return <div className="brand"><span className="brand-mark"><Command size={18} strokeWidth={2.5} /></span><span>taskflow<span className="brand-dot">.</span></span></div> }
function AppShell() {
  const { user, signOut } = useAuth(); const [tasks, setTasks] = useState([]); const [summary, setSummary] = useState({ total: 0, pending: 0, progress: 0, completed: 0, high: 0, overdue: 0 }); const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 }); const [loading, setLoading] = useState(true); const [taskError, setTaskError] = useState(''); const [query, setQuery] = useState(''); const [statusFilter, setStatusFilter] = useState('All status'); const [priorityFilter, setPriorityFilter] = useState('All priorities'); const [overdueOnly, setOverdueOnly] = useState(false); const [sortBy, setSortBy] = useState('createdAt'); const [listPage, setListPage] = useState(1); const [page, setPage] = useState('Overview'); const [modal, setModal] = useState(null); const [mobileNav, setMobileNav] = useState(false); const listRequestId = useRef(0); const summaryRequestId = useRef(0); const mobileMenuButton = useRef(null); const mobileCloseButton = useRef(null)
  const loadTasks = useCallback(async (signal) => { const requestId = ++listRequestId.current; setLoading(true); setTaskError(''); try { const { data } = await api.get('/tasks', { signal, params: { page: listPage, limit: 20, sort: sortBy, overdue: overdueOnly ? 'true' : undefined, search: query || undefined, status: statusFilter === 'All status' ? undefined : statusFilter, priority: priorityFilter === 'All priorities' ? undefined : priorityFilter } }); if (signal?.aborted || requestId !== listRequestId.current) return; setTasks(data.tasks); setPagination(data.pagination); if (data.pagination.page !== listPage) setListPage(data.pagination.page) } catch (error) { if (!signal?.aborted && requestId === listRequestId.current && error.code !== 'ERR_CANCELED' && error.response?.status !== 401) setTaskError(error.response?.data?.message || 'Unable to load tasks. Check your connection and try again.') } finally { if (!signal?.aborted && requestId === listRequestId.current) setLoading(false) } }, [query, statusFilter, priorityFilter, overdueOnly, sortBy, listPage])
  const loadSummary = useCallback(async (signal) => { const requestId = ++summaryRequestId.current; try { const { data } = await api.get('/tasks/summary', { signal }); if (!signal?.aborted && requestId === summaryRequestId.current) setSummary(data.summary) } catch (error) { if (!signal?.aborted && requestId === summaryRequestId.current && error.code !== 'ERR_CANCELED' && error.response?.status !== 401) toast.error(error.response?.data?.message || 'Unable to refresh dashboard totals') } }, [])
  useEffect(() => { const controller = new AbortController(); const timer = window.setTimeout(() => loadTasks(controller.signal), 160); return () => { window.clearTimeout(timer); controller.abort() } }, [loadTasks])
  useEffect(() => { const controller = new AbortController(); const timer = window.setTimeout(() => loadSummary(controller.signal), 0); return () => { window.clearTimeout(timer); controller.abort() } }, [loadSummary])
  const clearFilters = () => { setQuery(''); setStatusFilter('All status'); setPriorityFilter('All priorities'); setOverdueOnly(false); setSortBy('createdAt'); setListPage(1) }
  const counts = summary; const percent = counts.total ? Math.round(counts.completed / counts.total * 100) : 0
  const saveTask = async (value) => { try { if (modal?.task) { await api.patch(`/tasks/${modal.task._id}`, value); toast.success('Task updated') } else { await api.post('/tasks', value); toast.success('Task created') } setModal(null); let listRefresh; if (!modal?.task && listPage !== 1) { setListPage(1); listRefresh = Promise.resolve() } else { listRefresh = loadTasks() } await Promise.all([listRefresh, loadSummary()]); return null } catch (error) { return error.response?.data?.errors?.[0]?.message || error.response?.data?.message || 'Could not save task. Please try again.' } }
  const removeTask = async (task) => { if (!window.confirm(`Delete “${task.title}”? This can’t be undone.`)) return; try { await api.delete(`/tasks/${task._id}`); toast.success('Task deleted'); await Promise.all([loadTasks(), loadSummary()]) } catch (error) { if (error.response?.status !== 401) toast.error(error.response?.data?.message || 'Could not delete task') } }
  const setTaskStatus = async (task, status) => { try { await api.patch(`/tasks/${task._id}`, { status }); toast.success('Status updated'); await Promise.all([loadTasks(), loadSummary()]) } catch (error) { if (error.response?.status !== 401) toast.error(error.response?.data?.message || 'Could not update task') } }
  const navItems = [{ name: 'Overview', icon: LayoutDashboard }, { name: 'All tasks', icon: ClipboardList }]
  useEffect(() => {
    if (!mobileNav) return undefined
    mobileCloseButton.current?.focus()
    const closeOnEscape = event => {
      if (event.key === 'Escape') {
        setMobileNav(false)
        mobileMenuButton.current?.focus()
      } else if (event.key === 'Tab') {
        const focusable = [...document.querySelectorAll('#workspace-navigation button:not(:disabled)')]
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last?.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first?.focus()
        }
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [mobileNav])
  return <div className="workspace"><aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`} id="workspace-navigation" aria-label="Workspace navigation"><div className="sidebar-top"><Brand /><button ref={mobileCloseButton} className="icon-button mobile-close" onClick={() => { setMobileNav(false); mobileMenuButton.current?.focus() }} aria-label="Close navigation"><X size={18} /></button></div><div className="workspace-label">WORKSPACE</div><nav className="side-nav">{navItems.map(item => <button key={item.name} className={`nav-item ${page === item.name ? 'nav-active' : ''}`} aria-current={page === item.name ? 'page' : undefined} onClick={() => { setPage(item.name); setMobileNav(false); mobileMenuButton.current?.focus() }}><item.icon size={17} />{item.name}{item.name === 'All tasks' && <span className="nav-count">{counts.total}</span>}</button>)}</nav><div className="side-divider" /><div className="workspace-label">PREFERENCES</div><button className="nav-item" onClick={() => toast('Account settings are coming soon', { icon: 'ℹ️' })}><Settings2 size={17} />Settings</button><div className="sidebar-spacer" /><div className="sidebar-tip"><div className="tip-icon"><Sparkles size={15} /></div><strong>Make space for focus</strong><p>Small steps, done consistently, lead to remarkable progress.</p><div className="tip-progress"><span /></div><small>YOUR WEEKLY MOMENTUM</small></div><div className="profile-row"><div className="avatar">{user?.name?.trim()?.[0]?.toUpperCase() || 'U'}</div><div className="profile-info"><strong>{user?.name || 'Your account'}</strong><span>{user?.email || ''}</span></div><button className="icon-button logout-button" title="Sign out" aria-label="Sign out" onClick={signOut}><LogOut size={17} /></button></div></aside>
  <main className="main-panel"><header className="topbar"><button ref={mobileMenuButton} className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open navigation" aria-expanded={mobileNav} aria-controls="workspace-navigation"><Menu size={19} /></button><div className="breadcrumb">Workspace <span>/</span> <strong>{page}</strong></div><div className="topbar-actions"><div className="date-chip"><span className="live-dot" /> All systems operational</div><button className="avatar top-avatar" title={user?.name} aria-label={`Signed in as ${user?.name || 'user'}`}>{user?.name?.[0]?.toUpperCase() || 'U'}</button></div></header><div className="page-content"><div className="welcome-row"><div><p className="eyebrow">{new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date()).toUpperCase()}</p><h1>{page === 'Overview' ? <>Good to see you, {user?.name?.split(' ')[0] || 'there'} <span className="wave" aria-hidden="true">✳</span></> : 'All tasks'}</h1><p className="welcome-sub">{page === 'Overview' ? 'Here’s what’s happening with your work today.' : 'Keep your projects moving, one task at a time.'}</p></div><button className="button button-primary" onClick={() => setModal({})}><Plus size={16} /> New task</button></div>
  {page === 'Overview' && <><section className="stats-grid"><StatCard label="Total tasks" value={counts.total} detail="Across your workspace" icon={ClipboardList} tone="blue" onClick={() => { clearFilters(); setPage('All tasks') }} /><StatCard label="In progress" value={counts.progress} detail="Currently in motion" icon={Activity} tone="purple" onClick={() => { clearFilters(); setStatusFilter('In Progress'); setPage('All tasks') }} /><StatCard label="Completed" value={counts.completed} detail="Nice work so far" icon={CheckCircle2} tone="green" onClick={() => { clearFilters(); setStatusFilter('Completed'); setPage('All tasks') }} /><StatCard label="High priority" value={counts.high} detail="Needs your attention" icon={ArrowUpRight} tone="orange" onClick={() => { clearFilters(); setPriorityFilter('High'); setPage('All tasks') }} /><StatCard label="Overdue" value={counts.overdue} detail="Past due, still open" icon={Clock3} tone="orange" onClick={() => { clearFilters(); setOverdueOnly(true); setPage('All tasks') }} /></section><section className="overview-grid"><div className="panel progress-panel"><div className="panel-heading"><div><p className="eyebrow">YOUR OVERVIEW</p><h2>Task completion</h2></div><button className="select-button" onClick={() => setPage('All tasks')}>All time <ChevronDown size={14} /></button></div><div className="progress-content"><div className="ring-wrap"><svg viewBox="0 0 120 120" className="progress-ring" aria-label={`${percent}% tasks completed`}><circle cx="60" cy="60" r="49" className="ring-track" /><circle cx="60" cy="60" r="49" className="ring-value" style={{ strokeDasharray: `${percent * 3.079} 308` }} /></svg><div className="ring-label"><strong>{percent}%</strong><span>completed</span></div></div><div className="progress-copy"><span className="completed-mark"><Check size={14} /></span><strong>{counts.completed} of {counts.total} tasks completed</strong><p>{counts.total ? 'Keep up the steady progress. Every task counts.' : 'Create your first task to start tracking progress.'}</p><button className="text-link" onClick={() => { clearFilters(); setStatusFilter('Completed'); setPage('All tasks') }}>View completed tasks <ArrowUpRight size={14} /></button></div></div><div className="progress-legend"><span><i className="legend-dot done" />Completed <b>{counts.completed}</b></span><span><i className="legend-dot active" />In progress <b>{counts.progress}</b></span><span><i className="legend-dot pending" />Pending <b>{counts.pending}</b></span></div></div><div className="panel summary-panel"><div className="panel-heading"><div><p className="eyebrow">TASK BREAKDOWN</p><h2>By status</h2></div><BarChart3 size={18} className="muted-icon" /></div><div className="bar-summary">{[["Pending", counts.pending], ["In Progress", counts.progress], ["Completed", counts.completed]].map(([s, n], i) => { const width = counts.total ? Math.max(n ? 7 : 0, n / counts.total * 100) : 0; return <div className="bar-row" key={s}><div className="bar-label"><span>{s}</span><b>{n}</b></div><div className="bar-track"><div className={`bar-fill bar-${i}`} style={{ width: `${width}%` }} /></div></div> })}</div><div className="summary-footer"><span><Clock3 size={14} /> {counts.overdue} overdue tasks</span><button className="text-link" onClick={() => { clearFilters(); setOverdueOnly(true); setPage('All tasks') }}>Review <ArrowUpRight size={14} /></button></div></div></section></>}
  <section className="panel tasks-panel"><div className="task-panel-heading"><div><p className="eyebrow">WORKSPACE</p><h2>{page === 'Overview' ? 'Recent tasks' : 'All tasks'} <span className="heading-count">{page === 'Overview' ? counts.total : pagination.total}</span></h2></div>{page === 'Overview' && <button className="text-link" onClick={() => setPage('All tasks')}>View all <ArrowUpRight size={14} /></button>}</div><div className="task-toolbar"><label className="search-box"><Search size={16} aria-hidden="true" /><input aria-label="Search tasks" value={query} onChange={e => { setQuery(e.target.value); setListPage(1) }} placeholder="Search tasks..." /></label><div className="filter-wrap"><Filter size={15} className="filter-icon" aria-hidden="true" /><select aria-label="Filter by status" value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setListPage(1) }}><option>All status</option>{statuses.map(s => <option key={s}>{s}</option>)}</select><select aria-label="Filter by priority" value={priorityFilter} onChange={e => { setPriorityFilter(e.target.value); setListPage(1) }}><option>All priorities</option>{priorities.map(s => <option key={s}>{s}</option>)}</select><select aria-label="Sort tasks" value={sortBy} onChange={e => { setSortBy(e.target.value); setListPage(1) }}><option value="createdAt">Newest</option><option value="dueDate">Due date</option><option value="priority">Priority</option><option value="title">A to Z</option></select></div><div className="filter-actions"><label className="overdue-toggle"><input type="checkbox" checked={overdueOnly} onChange={e => { setOverdueOnly(e.target.checked); setListPage(1) }} /> Overdue only</label>{(query || statusFilter !== 'All status' || priorityFilter !== 'All priorities' || overdueOnly || sortBy !== 'createdAt') && <button className="clear-filters" onClick={clearFilters}>Clear filters</button>}</div></div><TaskList tasks={page === 'Overview' ? tasks.slice(0, 5) : tasks} loading={loading} error={taskError} onRetry={() => loadTasks()} onEdit={task => setModal({ task })} onDelete={removeTask} onStatus={setTaskStatus} /><div className="pagination-bar"><span>Showing {pagination.total ? Math.min((pagination.page - 1) * 20 + 1, pagination.total) : 0}–{Math.min(pagination.page * 20, pagination.total)} of {pagination.total}</span><div><button className="button button-quiet" disabled={listPage <= 1 || loading} onClick={() => setListPage(value => value - 1)}>Previous</button><span>Page {pagination.page} of {Math.max(1, pagination.pages)}</span><button className="button button-quiet" disabled={listPage >= pagination.pages || loading} onClick={() => setListPage(value => value + 1)}>Next</button></div></div></section><footer className="page-footer"><span>TaskFlow <span className="brand-dot">·</span> Made for meaningful work</span><span><CircleHelp size={14} /> Need a hand? <a href="mailto:support@taskflow.local">Get in touch</a></span></footer></div></main>{modal && <TaskModal task={modal.task} onClose={() => setModal(null)} onSave={saveTask} />}{mobileNav && <button className="mobile-backdrop" aria-label="Close navigation" onClick={() => { setMobileNav(false); mobileMenuButton.current?.focus() }} />}</div>
}
function StatCard({ label, value, detail, icon: Icon, tone, onClick }) { return <button type="button" className="stat-card stat-card-button" onClick={onClick}><span className="stat-top"><span>{label}</span><span className={`stat-icon ${tone}`}><Icon size={17} /></span></span><span className="stat-value">{value}</span><span className="stat-detail"><span className="stat-indicator">↗</span>{detail}</span></button> }
function TaskList({ tasks, loading, error, onRetry, onEdit, onDelete, onStatus }) {
  if (loading) return <div className="task-state" role="status"><span className="spinner" />Loading your tasks…</div>
  if (error) return <div className="task-state empty-state error-state" role="alert"><div className="empty-icon"><CircleHelp size={22} /></div><strong>Tasks could not be loaded</strong><span>{error}</span><button className="button button-quiet" onClick={onRetry}>Try again</button></div>
  if (!tasks.length) return <div className="task-state empty-state"><div className="empty-icon"><ClipboardList size={22} /></div><strong>No tasks found</strong><span>Create a task or adjust your search and filters.</span></div>
  return <div className="table-scroll"><table className="task-table"><thead><tr><th scope="col">TASK</th><th scope="col">STATUS</th><th scope="col">PRIORITY</th><th scope="col">DUE DATE</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead><tbody>{tasks.map(task => { const overdue = isOverdue(task); return <tr key={task._id} className={overdue ? 'task-overdue' : ''}><td><button className="task-title-button" onClick={() => onEdit(task)}><span className={`task-check ${task.status === 'Completed' ? 'task-done' : ''}`} aria-hidden="true">{task.status === 'Completed' && <Check size={12} />}</span><span><strong>{task.title}</strong><small>{task.description || 'No description'}</small></span></button></td><td><select aria-label={`Status for ${task.title}`} className={`status-pill status-${task.status.toLowerCase().replace(' ', '-')}`} value={task.status} onChange={e => onStatus(task, e.target.value)}>{statuses.map(status => <option key={status}>{status}</option>)}</select></td><td><span className={`priority-pill priority-${task.priority.toLowerCase()}`}><i aria-hidden="true" />{task.priority}</span></td><td><span className="due-date">{formatDate(task.dueDate)}</span>{overdue && <span className="overdue-label">Overdue</span>}</td><td><div className="row-actions"><button className="icon-button" onClick={() => onEdit(task)} title="View or edit task" aria-label={`View or edit ${task.title}`}><Settings2 size={15} /></button><button className="icon-button delete-action" onClick={() => onDelete(task)} title="Delete task" aria-label={`Delete ${task.title}`}><Trash2 size={15} /></button></div></td></tr> })}</tbody></table></div>
}
function TaskModal({ task, onClose, onSave }) {
  const [form, setForm] = useState({ title: task?.title || '', description: task?.description || '', status: task?.status || 'Pending', priority: task?.priority || 'Medium', dueDate: dateKey(task?.dueDate) })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dialogRef = useRef(null)
  useEffect(() => {
    const previousFocus = document.activeElement
    dialogRef.current?.querySelector('input')?.focus()
    return () => previousFocus instanceof HTMLElement && previousFocus.focus()
  }, [])
  const handleKeyDown = event => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key !== 'Tab') return
    const focusable = [...dialogRef.current.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')]
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }
  const submit = async event => {
    event.preventDefault()
    if (!form.title.trim()) {
      setError('Enter a task title before saving.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const message = await onSave({ ...form, title: form.title.trim(), dueDate: form.dueDate || null })
      if (message) setError(message)
    } finally {
      setBusy(false)
    }
  }
  return <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}><section ref={dialogRef} className="task-modal" role="dialog" aria-modal="true" aria-labelledby="task-modal-title" onKeyDown={handleKeyDown}><div className="modal-heading"><div><p className="eyebrow">{task ? 'KEEP IT MOVING' : 'ADD TO YOUR WORKSPACE'}</p><h2 id="task-modal-title">{task ? 'Task details' : 'Create a task'}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close task dialog"><X size={18} /></button></div>{task && <div className="task-meta"><span>Created {formatDate(task.createdAt)}</span><span>Updated {formatDate(task.updatedAt)}</span></div>}<form onSubmit={submit} className="task-form" noValidate><label>Task title<input autoFocus maxLength="100" required aria-invalid={error === 'Enter a task title before saving.'} aria-describedby={error ? 'task-form-error' : undefined} placeholder="What needs to get done?" value={form.title} onChange={event => { setForm({ ...form, title: event.target.value }); if (error) setError('') }} /></label><label>Description <span className="optional">Optional</span><textarea rows="3" maxLength="1000" placeholder="Add a little more context…" value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} /></label><div className="form-pair"><label>Status<select value={form.status} onChange={event => setForm({ ...form, status: event.target.value })}>{statuses.map(status => <option key={status}>{status}</option>)}</select></label><label>Priority<select value={form.priority} onChange={event => setForm({ ...form, priority: event.target.value })}>{priorities.map(priority => <option key={priority}>{priority}</option>)}</select></label></div><label>Due date <span className="optional">Optional</span><input type="date" value={form.dueDate} onChange={event => setForm({ ...form, dueDate: event.target.value })} /></label>{error && <p className="form-error" id="task-form-error" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="button button-quiet" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={busy}>{busy ? 'Saving…' : task ? 'Save changes' : 'Create task'} <ArrowUpRight size={15} /></button></div></form></section></div>
}
function App() { return <BrowserRouter><AuthProvider><Toaster position="top-right" toastOptions={{ duration: 3200 }} /><Routes><Route path="/login" element={<AuthPage />} /><Route path="/register" element={<AuthPage register />} /><Route path="/" element={<Protected><AppShell /></Protected>} /><Route path="*" element={<Navigate to="/" replace />} /></Routes></AuthProvider></BrowserRouter> }
export default App
