import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import process from 'node:process'
import { dateKey, formatDate, isOverdue } from '../src/taskDates.js'

describe('date-only task handling', () => {
  it('keeps the calendar day stable when Mongo returns a UTC date', () => {
    assert.equal(dateKey('2026-01-02T00:00:00.000Z'), '2026-01-02')
    assert.equal(formatDate('2026-01-02T00:00:00.000Z'), 'Jan 2, 2026')
    assert.equal(formatDate('2026-01-02'), 'Jan 2, 2026')
    const originalTimezone = process.env.TZ
    try {
      process.env.TZ = 'America/Los_Angeles'
      const west = formatDate('2026-01-02T00:00:00.000Z')
      process.env.TZ = 'Pacific/Kiritimati'
      assert.equal(formatDate('2026-01-02T00:00:00.000Z'), west)
    } finally {
      if (originalTimezone === undefined) delete process.env.TZ
      else process.env.TZ = originalTimezone
    }
  })

  it('marks only past, incomplete due dates as overdue', () => {
    const today = '2026-01-02'
    assert.equal(isOverdue({ dueDate: '2026-01-01T00:00:00.000Z', status: 'Pending' }, today), true)
    assert.equal(isOverdue({ dueDate: '2026-01-02', status: 'In Progress' }, today), false)
    assert.equal(isOverdue({ dueDate: '2026-01-01', status: 'Completed' }, today), false)
    assert.equal(isOverdue({ dueDate: null, status: 'Pending' }, today), false)
  })
})
