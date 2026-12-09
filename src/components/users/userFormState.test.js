import assert from 'node:assert/strict'
import test from 'node:test'
import { getUserEmailFormValue } from './userFormState.js'

test('reopens the user editor with the pending email until verification completes', () => {
  assert.equal(
    getUserEmailFormValue({ email: 'current@example.com', pendingEmail: 'pending@example.com' }),
    'pending@example.com'
  )
})

test('uses the synchronized profile email after verification', () => {
  assert.equal(getUserEmailFormValue({ email: 'updated@example.com', pendingEmail: null }), 'updated@example.com')
})
