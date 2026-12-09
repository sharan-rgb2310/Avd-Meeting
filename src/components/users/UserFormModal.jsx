import { useEffect, useState } from 'react'
import Modal from '../ui/Modal'
import Button from '../ui/Button'
import Input from '../ui/Input'
import Select from '../ui/Select'
import { Eye, EyeOff } from 'lucide-react'
import { AUTH_METHODS, DEPARTMENTS, ROLES, USER_STATUSES } from '../../data/seedData'
import { isEmail, required } from '../../utils/validators'
import { getUserEmailFormValue } from './userFormState'

const EMPTY = {
  name: '', email: '', password: '', role: 'User', status: 'Invited', authMethod: 'Email',
  teamId: '', department: 'Sales', phone: '', title: '',
}

const UserFormModal = ({
  open,
  onClose,
  onSubmit,
  user,
  selfEdit = false,
  cloudMode = false,
  canChangeRoles = false,
  roleOptions = [],
  emailOnly = false,
  emailReadOnly = false,
  teams = [],
  existingEmails = [],
}) => {
  const [values, setValues] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const selectableRoles = canChangeRoles ? ROLES : !user ? roleOptions : []

  useEffect(() => {
    if (open) {
      setValues(user ? { ...EMPTY, ...user, email: getUserEmailFormValue(user), password: '' } : EMPTY)
      setErrors({})
      setShowPassword(false)
    } else {
      setValues((current) => ({ ...current, password: '' }))
    }
  }, [open, user])

  const set = (key) => (e) => {
    const value = e?.target ? e.target.value : e
    setValues((v) => ({ ...v, [key]: value }))
    setErrors((prev) => ({ ...prev, [key]: undefined }))
  }

  const submit = async () => {
    const next = {}
    const email = String(values.email || '').trim().toLowerCase()
    const currentEmail = getUserEmailFormValue(user).trim().toLowerCase()
    if (required(values.name)) next.name = 'Enter the person’s name.'
    if (required(values.email)) next.email = 'Enter an email address.'
    else if (!isEmail(values.email)) next.email = 'Enter a valid email address.'
    else if (existingEmails.includes(email) && email !== currentEmail)
      next.email = 'Someone in the workspace already uses this email.'
    if (!user && !selfEdit && cloudMode && !values.password) next.password = 'Enter a password for this account.'
    if (!selfEdit && selectableRoles.length && !values.role?.trim()) next.role = 'Choose a role for this account.'
    setErrors(next)
    if (Object.keys(next).length) return
    setSubmitting(true)
    try {
      await onSubmit(values)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={selfEdit ? 'Edit your profile' : user ? 'Edit user' : 'Add user'}
      description={
        selfEdit
          ? 'Update your own account details.'
          : user
            ? emailOnly
              ? 'Update this account’s email address.'
              : cloudMode
                ? 'Update this account’s directory details.'
                : 'Update this local directory entry.'
            : cloudMode
              ? 'Create a Supabase account with immediate sign-in access.'
              : 'Add a local directory entry. Account invitations require Supabase.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={submit} loading={submitting}>
            {selfEdit || user ? 'Save changes' : 'Add user'}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Full name" value={values.name} onChange={set('name')} error={errors.name} placeholder="Sarah Parker" readOnly={emailOnly} />
        <Input
          label="Email"
          type="email"
          value={values.email}
          onChange={set('email')}
          error={errors.email}
          placeholder="sarah@avdynamics.com"
          hint={emailReadOnly ? 'Only an Admin can change another user’s email address.' : undefined}
          readOnly={emailReadOnly}
        />
        <Input label="Designation" value={values.title} onChange={set('title')} placeholder="Product Designer" readOnly={emailOnly} />
        <Input label="Phone" value={values.phone} onChange={set('phone')} placeholder="+1 415 220 8812" readOnly={emailOnly} />
        {!selfEdit && selectableRoles.length > 0 && (
          <Select label="Role" value={values.role || 'User'} onChange={set('role')} options={selectableRoles} error={errors.role} />
        )}
        <Select label="Department" value={values.department} onChange={set('department')} options={DEPARTMENTS} disabled={emailOnly} />
        {!user && !selfEdit && cloudMode && (
          <Input
            label="Password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={values.password}
            onChange={set('password')}
            error={errors.password}
            placeholder="Enter a password"
            trailing={
              <button
                type="button"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="rounded-lg p-1.5 text-muted transition-colors hover:bg-slate-100 hover:text-ink"
              >
                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            }
          />
        )}
        {!cloudMode && !selfEdit && (
          <>
            <Select label="Status" value={values.status} onChange={set('status')} options={USER_STATUSES} disabled={emailOnly} />
            <Select label="Authentication method" value={values.authMethod} onChange={set('authMethod')} options={AUTH_METHODS} disabled={emailOnly} />
            <Select label="Team" value={values.teamId} onChange={set('teamId')} placeholder="No team" options={teams.map((t) => ({ value: t.id, label: t.name }))} disabled={emailOnly} />
          </>
        )}
      </div>
    </Modal>
  )
}

export default UserFormModal
