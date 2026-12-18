import { getMeetingParticipantIds } from './meetingAccess.js'

export const ROLE_NAMES = ['Admin', 'Manager', 'Editor', 'User', 'Guest']

export const normalizeRole = (role) => {
  const normalized = String(role || '').trim().toLowerCase()
  if (normalized === 'admin') return 'Admin'
  if (normalized === 'manager') return 'Manager'
  if (['editor', 'group manager', 'project manager'].includes(normalized)) return 'Editor'
  if (normalized === 'guest' || normalized === 'viewer') return 'Guest'
  return 'User'
}

export const canManageUsers = (role) => ['Admin', 'Editor', 'Manager'].includes(role)
export const canChangeRoles = (role) => role === 'Admin'
export const canEditProfiles = (role) => ['Admin', 'Editor', 'Manager'].includes(role)
export const canDeleteUsers = (role) => ['Admin', 'Manager'].includes(role)
export const canDeleteRecords = (role) => !['Editor', 'Guest', 'Manager'].includes(role)
export const canAccessModule = (role, module) =>
  role !== 'Guest' || ['dashboard', 'meetings'].includes(module)

export const isTeamMember = (team, userId) => {
  if (!team || !userId) return false
  return (team.memberIds || []).map(String).includes(String(userId))
}

export const canViewActionItem = (item, meeting, userId) => {
  if (!item || !userId) return false
  const currentUserId = String(userId)
  if (
    String(item.assigneeId || '') === currentUserId ||
    String(item.createdBy || '') === currentUserId
  ) return true

  if (item.meetingId) {
    if (!meeting) return false
    const meetingOwnerId = meeting.ownerId || meeting.owner_id ||
      meeting.workspaceOwnerId || meeting.sharedOwnerId || meeting.createdBy || meeting.created_by
    return String(meetingOwnerId || '') === currentUserId ||
      getMeetingParticipantIds(meeting).includes(currentUserId)
  }

  return false
}

export const canViewDocument = (document, meeting, userId) => {
  if (!document || !userId) return false
  const currentUserId = String(userId)

  if (document.meetingId) {
    return Boolean(meeting) && getMeetingParticipantIds(meeting).includes(currentUserId)
  }

  return String(document.uploadedBy || document.ownerId || '') === currentUserId
    || (document.sharedWith || []).map(String).includes(currentUserId)
}
