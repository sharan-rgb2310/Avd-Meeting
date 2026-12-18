import { KEYS, getData, addItem, updateItem, deleteItem, findItem } from './storageService'
import { uid } from '../utils/format'
import { logActivity } from './dashboardService'

export const listActionItems = () => getData(KEYS.actionItems, [])
export const getActionItem = (id) => findItem(KEYS.actionItems, id)

export const createActionItem = (values, actorName = 'Someone', actorId = '') => {
  const item = addItem(KEYS.actionItems, {
    id: uid('act'),
    status: 'In Progress',
    priority: 'Medium',
    remarks: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...values,
    createdBy: actorId || values.createdBy || '',
  })
  logActivity(`${actorName} created action item ${item.title}`, 'action', item.id, item.companyId)
  return item
}

export const updateActionItem = (id, patch, actorName) => {
  const updated = updateItem(KEYS.actionItems, id, (entry) => ({
    ...entry,
    ...(typeof patch === 'function' ? patch(entry) : patch),
    updatedAt: new Date().toISOString(),
  }))
  if (updated && actorName) {
    logActivity(`${actorName} updated ${updated.title}`, 'action', updated.id, updated.companyId)
  }
  return updated
}

export const removeActionItem = (id) => deleteItem(KEYS.actionItems, id)

export const moveActionItem = (id, status, actorName = 'Someone') => {
  const updated = updateActionItem(id, { status })
  if (updated) logActivity(`${actorName} moved ${updated.title} to ${status}`, 'action', id, updated.companyId)
  return updated
}

export const addActionItemProgress = (id, message, actorName, actorId) => {
  const text = String(message || '').trim()
  if (!text) throw new Error('Enter an update before submitting.')
  if (!actorId) throw new Error('Sign in before submitting an update.')

  const updated = updateActionItem(id, (item) => ({
    ...item,
    progressUpdates: [
      ...(Array.isArray(item.progressUpdates) ? item.progressUpdates : []),
      {
        id: uid('progress'),
        userId: actorId,
        userName: actorName || 'Workspace user',
        message: text,
        createdAt: new Date().toISOString(),
      },
    ],
  }), actorName)

  if (!updated) throw new Error('This action item could not be found.')
  return updated
}

export const editActionItemProgress = (id, updateId, message, actorName, actorId) => {
  const text = String(message || '').trim()
  if (!text) throw new Error('Enter an update before saving.')
  if (!actorId) throw new Error('Sign in before editing an update.')

  const item = getActionItem(id)
  const existingUpdate = item?.progressUpdates?.find((update) => update.id === updateId)
  if (!existingUpdate) throw new Error('This update could not be found.')
  if (String(existingUpdate.userId) !== String(actorId)) {
    throw new Error('You can only edit your own updates.')
  }

  return updateActionItem(id, (current) => ({
    ...current,
    progressUpdates: current.progressUpdates.map((update) =>
      update.id === updateId ? { ...update, message: text } : update
    ),
  }), actorName)
}

export const deleteActionItemProgress = (id, updateId, actorName, actorId) => {
  if (!actorId) throw new Error('Sign in before deleting an update.')

  const item = getActionItem(id)
  const existingUpdate = item?.progressUpdates?.find((update) => update.id === updateId)
  if (!existingUpdate) throw new Error('This update could not be found.')
  if (String(existingUpdate.userId) !== String(actorId)) {
    throw new Error('You can only delete your own updates.')
  }

  return updateActionItem(id, (current) => ({
    ...current,
    progressUpdates: current.progressUpdates.filter((update) => update.id !== updateId),
  }), actorName)
}
