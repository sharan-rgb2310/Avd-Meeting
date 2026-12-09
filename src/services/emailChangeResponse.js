const normalizeEmail = (email) => String(email || '').trim().toLowerCase()

export const assertEmailChangeWasAccepted = ({
  requestedEmail,
  currentEmail,
  profile,
  emailChange,
}) => {
  const requested = normalizeEmail(requestedEmail)
  if (!requested || requested === normalizeEmail(currentEmail)) return

  const profileEmail = normalizeEmail(profile?.email)
  const pendingEmail = emailChange?.status === 'pending_verification'
    ? normalizeEmail(emailChange.email)
    : ''

  if (requested === profileEmail || requested === pendingEmail) return

  throw new Error('The server did not confirm this email change. The existing email address remains active.')
}
