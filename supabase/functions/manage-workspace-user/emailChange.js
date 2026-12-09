const normalizeEmail = (value) => String(value || '').trim().toLowerCase()

export class EmailChangeError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

export const isValidEmailAddress = (value) =>
  typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())

export const getManagedEmailPermissionError = (isAdmin, currentEmail, requestedEmail) =>
  !isAdmin && requestedEmail !== undefined && normalizeEmail(currentEmail) !== normalizeEmail(requestedEmail)
    ? 'Only an Admin can change another user’s email address.'
    : null

export const prepareEmailChange = ({ currentUser, requestedEmail }) => {
  const pendingEmail = normalizeEmail(currentUser?.new_email)
  if (requestedEmail === undefined) {
    return pendingEmail ? { status: 'pending_verification', email: pendingEmail } : null
  }

  const email = normalizeEmail(requestedEmail)
  if (!isValidEmailAddress(email)) throw new EmailChangeError('Enter a valid email address.')
  if (pendingEmail) {
    if (email !== pendingEmail) {
      throw new EmailChangeError('An email change is already pending verification. Complete it before requesting another change.', 409)
    }
    return { status: 'pending_verification', email: pendingEmail }
  }

  if (email === normalizeEmail(currentUser?.email)) return null
  return { status: 'requested', email }
}

const emailChangeErrorMessage = (error) => {
  const code = String(error?.code || '').toLowerCase()
  const message = String(error?.message || '').toLowerCase()
  if (
    ['email_exists', 'user_already_exists', 'email_address_not_unique'].includes(code) ||
    /already (registered|exists|in use)|already been taken/.test(message)
  ) {
    return new EmailChangeError('Another account already uses this email address.', 409)
  }
  if (code === 'email_address_invalid' || /invalid email|email address.*invalid/.test(message)) {
    return new EmailChangeError('Enter a valid email address.')
  }
  if (code === 'over_email_send_rate_limit' || error?.status === 429) {
    return new EmailChangeError('Too many verification requests. Please wait a few minutes and try again.', 429)
  }
  return new EmailChangeError(
    'Supabase could not create email verification links. Confirm Secure email change is enabled in Auth settings.',
    502
  )
}

export const requestEmailChange = async ({
  admin,
  currentEmail,
  newEmail,
  sendEmail,
}) => {
  const normalizedCurrentEmail = normalizeEmail(currentEmail)
  const normalizedNewEmail = normalizeEmail(newEmail)
  const links = []

  for (const type of ['email_change_current', 'email_change_new']) {
    let data
    let error
    try {
      ({ data, error } = await admin.auth.admin.generateLink({
        type,
        email: normalizedCurrentEmail,
        newEmail: normalizedNewEmail,
      }))
    } catch {
      throw new EmailChangeError(
        'Supabase could not create email verification links. Confirm Secure email change is enabled in Auth settings.',
        502
      )
    }
    if (error) throw emailChangeErrorMessage(error)
    const actionLink = data?.properties?.action_link
    if (typeof actionLink !== 'string' || !actionLink) {
      throw new EmailChangeError('Supabase did not return an email verification link.', 502)
    }
    links.push({
      type,
      recipient: type === 'email_change_current' ? normalizedCurrentEmail : normalizedNewEmail,
      actionLink,
    })
  }

  const deliveries = await Promise.allSettled(links.map((link) => sendEmail({
    ...link,
    currentEmail: normalizedCurrentEmail,
    newEmail: normalizedNewEmail,
  })))
  const failedDelivery = deliveries.find((delivery) =>
    delivery.status === 'rejected' || delivery.value !== true)
  if (failedDelivery) {
    if (failedDelivery.status === 'rejected' && failedDelivery.reason instanceof Error) {
      throw failedDelivery.reason
    }
    throw new EmailChangeError('One or more verification emails could not be sent. The email change remains unconfirmed.', 502)
  }

  return { status: 'pending_verification', email: normalizedNewEmail }
}
