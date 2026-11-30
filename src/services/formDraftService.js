import { persistWorkspaceChange } from './supabaseWorkspaceService'
import { getData } from './storageService'
import { supabase } from '../utils/supabase'

const LOCAL_DRAFT_PREFIX = 'avdynamics_form_draft'

export const createFormDraftId = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16)
    return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16)
  })
}

const localKey = (userId, module, scope) =>
  `${LOCAL_DRAFT_PREFIX}:${encodeURIComponent(userId)}:${module}:${encodeURIComponent(scope)}`

export const readLocalFormDraft = (userId, module, scope) => {
  try {
    const raw = window.localStorage.getItem(localKey(userId, module, scope))
    return raw ? JSON.parse(raw) : null
  } catch (error) {
    console.warn('A local form draft could not be read:', error.message)
    return null
  }
}

export const writeLocalFormDraft = (draft) => {
  window.localStorage.setItem(localKey(draft.userId, draft.module, draft.scope), JSON.stringify(draft))
}

export const removeLocalFormDraft = (userId, module, scope) => {
  window.localStorage.removeItem(localKey(userId, module, scope))
}

const requireDraftOwner = async (userId) => {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  if (!data.session?.user?.id || data.session.user.id !== userId) {
    throw new Error('Sign in again before syncing this draft.')
  }
}

export const loadRemoteFormDraft = async (userId, module, scope) => {
  if (!supabase) return null
  await requireDraftOwner(userId)
  const { data, error } = await supabase
    .from('form_drafts')
    .select('draft_id, user_id, module, scope, payload, updated_at')
    .eq('user_id', userId)
    .eq('module', module)
    .eq('scope', scope)
    .maybeSingle()
  if (error) throw error
  return data
    ? {
        draftId: data.draft_id,
        userId: data.user_id,
        module: data.module,
        scope: data.scope,
        payload: data.payload,
        updatedAt: data.updated_at,
      }
    : null
}

export const saveRemoteFormDraft = async (draft) => {
  if (!supabase) return false
  await requireDraftOwner(draft.userId)
  const { error } = await supabase
    .from('form_drafts')
    .upsert({
      draft_id: draft.draftId,
      user_id: draft.userId,
      module: draft.module,
      scope: draft.scope,
      payload: draft.payload,
      updated_at: draft.updatedAt,
    }, { onConflict: 'user_id,module,scope' })
  if (error) throw error
  return true
}

export const deleteRemoteFormDraft = async (userId, module, scope) => {
  if (!supabase) return
  await requireDraftOwner(userId)
  const { error } = await supabase
    .from('form_drafts')
    .delete()
    .eq('user_id', userId)
    .eq('module', module)
    .eq('scope', scope)
  if (error) throw error
}

export const persistFormSubmission = async (key, previousValue) => {
  if (!supabase) return
  await persistWorkspaceChange(key, getData(key, []), previousValue)
}

export const uploadDraftAttachment = async (userId, draftId, file) => {
  if (!supabase) return ''
  await requireDraftOwner(userId)
  const path = `${userId}/${draftId}/attachment`
  const { error } = await supabase.storage.from('form-drafts').upload(path, file, {
    contentType: file.type || undefined,
    upsert: true,
  })
  if (error) throw error
  return path
}

export const downloadDraftAttachment = async (path) => {
  if (!supabase || !path) return null
  const { data, error } = await supabase.storage.from('form-drafts').download(path)
  if (error) throw error
  return data
}

export const deleteDraftAttachment = async (path) => {
  if (!supabase || !path) return
  const { error } = await supabase.storage.from('form-drafts').remove([path])
  if (error) throw error
}
