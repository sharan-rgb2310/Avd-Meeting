import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getManagedEmailPermissionError,
  prepareEmailChange,
  requestEmailChange,
} from './emailChange.js'

test('requires a valid email and admin authorization for managed email changes', () => {
  assert.throws(
    () => prepareEmailChange({ currentUser: { email: 'old@example.com' }, requestedEmail: 'not-an-email' }),
    /valid email address/
  )
  assert.equal(
    getManagedEmailPermissionError(false, 'old@example.com', 'new@example.com'),
    'Only an Admin can change another user’s email address.'
  )
  assert.equal(getManagedEmailPermissionError(false, 'old@example.com', 'OLD@example.com'), null)
  assert.equal(getManagedEmailPermissionError(true, 'old@example.com', 'new@example.com'), null)
})

test('keeps an existing email change pending and prevents changing its target', () => {
  assert.deepEqual(
    prepareEmailChange({
      currentUser: { email: 'old@example.com', new_email: 'next@example.com' },
      requestedEmail: 'next@example.com',
    }),
    { status: 'pending_verification', email: 'next@example.com' }
  )
  assert.throws(
    () => prepareEmailChange({
      currentUser: { email: 'old@example.com', new_email: 'next@example.com' },
      requestedEmail: 'another@example.com',
    }),
    /already pending verification/
  )
})

test('generates and delivers confirmation links to both current and new addresses', async () => {
  const generated = []
  const delivered = []
  const admin = {
    auth: {
      admin: {
        generateLink: async (request) => {
          generated.push(request)
          return { data: { properties: { action_link: `https://auth.example/${request.type}` } }, error: null }
        },
      },
    },
  }

  const result = await requestEmailChange({
    admin,
    currentEmail: 'OLD@example.com',
    newEmail: 'NEW@example.com',
    sendEmail: async (email) => {
      delivered.push(email)
      return true
    },
  })

  assert.deepEqual(generated.map(({ type }) => type), ['email_change_current', 'email_change_new'])
  assert.deepEqual(delivered.map(({ recipient }) => recipient), ['old@example.com', 'new@example.com'])
  assert.ok(delivered.every(({ actionLink }) => actionLink.startsWith('https://auth.example/')))
  assert.deepEqual(result, { status: 'pending_verification', email: 'new@example.com' })
})

test('does not report success when Auth rejects a duplicate email or delivery fails', async () => {
  const duplicateAdmin = {
    auth: {
      admin: {
        generateLink: async () => ({ data: null, error: { code: 'email_exists' } }),
      },
    },
  }
  await assert.rejects(
    requestEmailChange({
      admin: duplicateAdmin,
      currentEmail: 'old@example.com',
      newEmail: 'taken@example.com',
      sendEmail: async () => true,
    }),
    /Another account already uses this email address/
  )

  const linkAdmin = {
    auth: {
      admin: {
        generateLink: async ({ type }) => ({
          data: { properties: { action_link: `https://auth.example/${type}` } },
          error: null,
        }),
      },
    },
  }
  await assert.rejects(
    requestEmailChange({
      admin: linkAdmin,
      currentEmail: 'old@example.com',
      newEmail: 'new@example.com',
      sendEmail: async ({ type }) => type === 'email_change_current',
    }),
    /verification emails could not be sent/
  )
})
