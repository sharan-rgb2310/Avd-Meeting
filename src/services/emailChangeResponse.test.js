import assert from 'node:assert/strict'
import test from 'node:test'
import { assertEmailChangeWasAccepted } from './emailChangeResponse.js'

test('rejects a successful-looking response that leaves the old email and has no pending change', () => {
  assert.throws(
    () => assertEmailChangeWasAccepted({
      requestedEmail: 'new@example.com',
      currentEmail: 'old@example.com',
      profile: { email: 'old@example.com' },
    }),
    /did not confirm this email change/
  )
})

test('accepts a pending verification response for the requested address', () => {
  assert.doesNotThrow(() => assertEmailChangeWasAccepted({
    requestedEmail: 'NEW@example.com',
    currentEmail: 'old@example.com',
    profile: { email: 'old@example.com' },
    emailChange: { status: 'pending_verification', email: 'new@example.com' },
  }))
})

test('accepts a response after the profile email has been updated', () => {
  assert.doesNotThrow(() => assertEmailChangeWasAccepted({
    requestedEmail: 'new@example.com',
    currentEmail: 'old@example.com',
    profile: { email: 'new@example.com' },
  }))
})
