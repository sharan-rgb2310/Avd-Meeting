import { KEYS, addItem, deleteItem, findItem, getData, resetWorkspace, updateItem } from './storageService'
import { uid } from '../utils/format'
import { syncUserDirectory } from './supabaseSharedWorkspaceService'
import { supabase } from '../utils/supabase'
import { getCurrentSession } from './authService'
import { ROLE_NAMES, normalizeRole as normalizeKnownRole } from '../utils/accessControl'
import { assertEmailChangeWasAccepted } from './emailChangeResponse'

const invokeUserFunction = async (body) => {
  const { data, error } = await supabase.functions.invoke('manage-workspace-user', { body })
  if (error) {
    let serverMessage
    if (error.context && typeof error.context.json === 'function') {
      try {
        serverMessage = (await error.context.json())?.error
      } catch {
        serverMessage = undefined
      }
    }
    throw new Error(serverMessage || error.message || 'The account request failed.')
  }
  if (data?.error) throw new Error(data.error)
  return data
}

const requireCurrentAccount = async (id) => {
  const { data, error } = await supabase.auth.getUser()
  if (error) throw error
  if (!data.user || data.user.id !== id) throw new Error('You can only manage your own account.')
  return data.user
}

const normalizeRole = (value) => {
  if (typeof value !== 'string' || !ROLE_NAMES.includes(value.trim())) {
    throw new Error('Choose Admin, Manager, Editor, User, or Guest.')
  }
  return normalizeKnownRole(value)
}

const currentRole = () => {
  const sessionUserId = getCurrentSession()?.userId
  const role = listUsers().find((user) => user.id === sessionUserId)?.role
  return role ? normalizeKnownRole(role) : null
}

const requireLocalRole = (roles, message) => {
  if (!roles.includes(currentRole())) throw new Error(message)
}

const guardLocalRoleChange = (userId, role) => {
  const users = listUsers()
  const current = users.find((user) => user.id === userId)
  if (current?.role !== role) {
    requireLocalRole(['Admin'], 'Only an Admin can change account roles.')
  }
}

const withLocalRole = (userId, patch) => {
  if (!Object.prototype.hasOwnProperty.call(patch, 'role')) return patch
  const role = normalizeRole(patch.role)
  guardLocalRoleChange(userId, role)
  return { ...patch, role }
}

export const listUsers = () => getData(KEYS.users, [])
export const getUser = (id) => findItem(KEYS.users, id)

export const createUser = async (values) => {
  if (!supabase) requireLocalRole(['Admin', 'Editor', 'Manager'], 'Only an Admin, Editor, or Manager can add users.')
  if (supabase) {
    await invokeUserFunction({
      action: 'createUser',
      name: values.name,
      email: values.email,
      password: values.password,
      role: values.role,
      department: values.department,
      title: values.title,
      phone: values.phone,
    })
    try {
      await syncUserDirectory()
      return {}
    } catch (error) {
      return {
        directorySyncError: error instanceof Error
          ? error.message
          : 'The user directory could not be refreshed.',
      }
    }
  }

  const role = normalizeRole(values.role)
  if (currentRole() !== 'Admin' && role !== 'User' && !(currentRole() === 'Manager' && role === 'Guest')) {
    throw new Error(currentRole() === 'Manager'
      ? 'Managers can assign only User or Guest roles.'
      : 'Editors can assign only User roles.')
  }
  const userValues = { ...values }
  delete userValues.password
  return addItem(KEYS.users, {
    id: uid('usr'),
    status: 'Invited',
    authMethod: 'Email',
    lastSeen: null,
    createdAt: new Date().toISOString(),
    ...userValues,
    role,
  })
}

export const updateUser = async (id, patch) => {
  if (supabase) {
    const caller = await requireCurrentAccount(id)
    const result = await invokeUserFunction({
      action: 'updateSelf',
      name: patch.name,
      role: patch.role,
      ...(patch.email && patch.email.trim().toLowerCase() !== caller.email?.toLowerCase()
        ? { email: patch.email }
        : {}),
      department: patch.department,
      title: patch.title,
      phone: patch.phone,
    })
    const { profile, emailChange } = result
    assertEmailChangeWasAccepted({
      requestedEmail: patch.email,
      currentEmail: caller.email,
      profile,
      emailChange,
    })
    updateItem(KEYS.users, id, {
      name: profile.name,
      role: profile.role,
      status: profile.status,
      department: profile.department || '',
      title: profile.title || '',
      phone: profile.phone || '',
      email: profile.email,
      pendingEmail: emailChange?.status === 'pending_verification' ? emailChange.email : null,
      isAuthAccount: true,
      workspaceShared: true,
    })
    let directorySyncError
    try {
      await syncUserDirectory({ force: true })
    } catch (error) {
      directorySyncError = error instanceof Error ? error.message : 'The user directory could not be refreshed.'
    }
    return { profile: findItem(KEYS.users, id), emailChange, directorySyncError }
  }
  requireLocalRole(['Admin', 'Editor', 'Manager'], 'Only an Admin, Editor, or Manager can edit profiles.')
  return updateItem(KEYS.users, id, withLocalRole(id, patch))
}

export const updateManagedUser = async (id, patch) => {
  if (!supabase) {
    requireLocalRole(['Admin', 'Editor', 'Manager'], 'Only an Admin, Editor, or Manager can edit profiles.')
    if (
      currentRole() !== 'Admin' &&
      patch.email !== undefined &&
      String(patch.email).trim().toLowerCase() !== String(getUser(id)?.email || '').trim().toLowerCase()
    ) {
      throw new Error('Only an Admin can change another user’s email address.')
    }
    if (currentRole() !== 'Admin' && normalizeKnownRole(getUser(id)?.role) === 'Admin'
      && Object.keys(patch).some((key) => key !== 'email')) {
      throw new Error('Only the email address can be updated for Admin profiles.')
    }
    return updateItem(KEYS.users, id, withLocalRole(id, patch))
  }
  const result = await invokeUserFunction({
    action: 'updateUser',
    userId: id,
    email: patch.email,
    name: patch.name,
    role: patch.role,
    department: patch.department,
    title: patch.title,
    phone: patch.phone,
  })
  const { profile, emailChange } = result
  assertEmailChangeWasAccepted({
    requestedEmail: patch.email,
    currentEmail: getUser(id)?.email,
    profile,
    emailChange,
  })
  updateItem(KEYS.users, id, {
    name: profile.name,
    role: profile.role,
    status: profile.status,
    department: profile.department || '',
    title: profile.title || '',
    phone: profile.phone || '',
    email: profile.email,
    pendingEmail: emailChange?.status === 'pending_verification' ? emailChange.email : null,
    isAuthAccount: true,
    workspaceShared: true,
  })
  let directorySyncError
  try {
    await syncUserDirectory({ force: true })
  } catch (error) {
    directorySyncError = error instanceof Error ? error.message : 'The user directory could not be refreshed.'
  }
  return { profile: findItem(KEYS.users, id), emailChange, directorySyncError }
}

export const setUserBlocked = async (id, blocked) => {
  if (!supabase) requireLocalRole(['Admin'], 'Only an Admin can activate or deactivate accounts.')
  if (!supabase) throw new Error('Admin account controls require a Supabase connection.')
  await invokeUserFunction({
    action: blocked ? 'blockUser' : 'unblockUser',
    userId: id,
  })
  await syncUserDirectory()
}

export const removeManagedUser = async (id) => {
  if (!supabase) {
    requireLocalRole(['Admin', 'Manager'], 'Only an Admin or Manager can delete users.')
    const target = getUser(id)
    if (currentRole() === 'Manager' && (id === getCurrentSession()?.userId || normalizeKnownRole(target?.role) === 'Admin')) {
      throw new Error('Managers cannot delete their own account or an Admin account.')
    }
    return deleteItem(KEYS.users, id)
  }
  await invokeUserFunction({ action: 'deleteUser', userId: id })
  await syncUserDirectory()
}

export const removeUser = async (id) => {
  if (!supabase) requireLocalRole(['Admin'], 'Only an Admin can delete user accounts.')
  if (supabase) {
    await requireCurrentAccount(id)
    const result = await invokeUserFunction({ action: 'deleteSelf' })
    resetWorkspace()
    const { error } = await supabase.auth.signOut({ scope: 'local' })
    if (error) throw error
    return result
  }
  return deleteItem(KEYS.users, id)
}

export const userMap = () =>
  Object.fromEntries(listUsers().map((u) => [u.id, u]))
