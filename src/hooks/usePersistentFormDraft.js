import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  createFormDraftId,
  deleteRemoteFormDraft,
  loadRemoteFormDraft,
  readLocalFormDraft,
  removeLocalFormDraft,
  saveRemoteFormDraft,
  writeLocalFormDraft,
} from '../services/formDraftService'
import { supabase } from '../utils/supabase'

const SAVE_DELAY = 800

const timestamp = (draft) => Date.parse(draft?.updatedAt || '') || 0

const usePersistentFormDraft = ({
  module,
  scope,
  userId,
  initialValues,
  enabled = true,
  serializeValues = (values) => values,
  deserializeValues = async (payload) => payload,
  onLocalSave,
  prepareCloudDraft,
  onClear,
}) => {
  const identity = enabled && userId ? `${userId}:${module}:${scope}` : ''
  const configRef = useRef(null)
  configRef.current = {
    module, scope, userId, initialValues, serializeValues, deserializeValues, onLocalSave, prepareCloudDraft, onClear,
  }
  const [values, setValuesState] = useState(initialValues)
  const [draftId, setDraftIdState] = useState('')
  const [status, setStatus] = useState('idle')
  const [ready, setReady] = useState(false)
  const valuesRef = useRef(initialValues)
  const currentDraftRef = useRef(null)
  const touchedRef = useRef(false)
  const generationRef = useRef(0)
  const revisionRef = useRef(0)
  const timerRef = useRef(null)
  const cloudQueueRef = useRef(Promise.resolve())
  const localQueueRef = useRef(Promise.resolve())
  const restoreSequenceRef = useRef(0)
  const identityRef = useRef(identity)
  identityRef.current = identity

  const setDraft = useCallback((draft, nextValues) => {
    currentDraftRef.current = draft
    valuesRef.current = nextValues
    setDraftIdState(draft?.draftId || '')
    setValuesState(nextValues)
  }, [])

  const buildDraft = useCallback((nextValues, updatedAt = new Date().toISOString()) => {
    const config = configRef.current
    const previous = currentDraftRef.current
    const previousPayload = previous?.payload || {}
    return {
      draftId: previous?.draftId || createFormDraftId(),
      userId: previous?.userId || config.userId,
      module: previous?.module || config.module,
      scope: previous?.scope || config.scope,
      payload: {
        ...previousPayload,
        ...config.serializeValues(nextValues),
      },
      updatedAt,
      revision: revisionRef.current,
    }
  }, [])

  const saveLocal = useCallback((draft, nextValues) => {
    try {
      writeLocalFormDraft(draft)
      const onLocalSave = configRef.current.onLocalSave
      if (onLocalSave) {
        localQueueRef.current = localQueueRef.current
          .catch(() => {})
          .then(() => onLocalSave(draft, nextValues))
        localQueueRef.current.catch((error) => {
          console.warn('A local form attachment could not be saved:', error.message)
          setStatus('error')
        })
      }
    } catch (error) {
      console.warn('A form draft could not be saved on this device:', error.message)
      setStatus('error')
    }
  }, [])

  const queueCloudSave = useCallback((draft, nextValues, generation, revision) => {
    const queuedSave = cloudQueueRef.current
      .catch(() => {})
      .then(async () => {
        const draftIdentity = `${draft.userId}:${draft.module}:${draft.scope}`
        const stillCurrent = identityRef.current === draftIdentity
        if (stillCurrent && (generation !== generationRef.current || revision !== revisionRef.current)) return false
        let cloudDraft = draft
        if (configRef.current.prepareCloudDraft) {
          cloudDraft = await configRef.current.prepareCloudDraft(draft, nextValues)
        }
        if (stillCurrent && (generation !== generationRef.current || revision !== revisionRef.current)) return false
        const savedRemotely = await saveRemoteFormDraft(cloudDraft)
        if (identityRef.current === draftIdentity) {
          currentDraftRef.current = cloudDraft
          if (savedRemotely) {
            writeLocalFormDraft(cloudDraft)
            setStatus('saved')
          } else {
            setStatus('local')
          }
        }
        return savedRemotely
      })
    cloudQueueRef.current = queuedSave
    return queuedSave
  }, [])

  const scheduleCloudSave = useCallback((draft, nextValues, generation, revision) => {
    if (timerRef.current) window.clearTimeout(timerRef.current)
    setStatus('saving')
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      queueCloudSave(draft, nextValues, generation, revision).catch((error) => {
        console.warn('A form draft could not be synced to Supabase:', error.message)
        setStatus('local')
      })
    }, SAVE_DELAY)
  }, [queueCloudSave])

  const setValues = useCallback((update) => {
    const nextValues = typeof update === 'function' ? update(valuesRef.current) : update
    valuesRef.current = nextValues
    touchedRef.current = true
    revisionRef.current += 1
    setValuesState(nextValues)
    const draft = buildDraft(nextValues)
    currentDraftRef.current = draft
    setDraftIdState(draft.draftId)
    saveLocal(draft, nextValues)
    scheduleCloudSave(draft, nextValues, generationRef.current, revisionRef.current)
    return nextValues
  }, [buildDraft, saveLocal, scheduleCloudSave])

  const saveDraftNow = useCallback(async () => {
    if (!identityRef.current || !userId) throw new Error('Sign in before saving a form draft.')
    if (timerRef.current) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    let revision
    let draft
    do {
      revision = revisionRef.current
      draft = buildDraft(valuesRef.current)
      currentDraftRef.current = draft
      setDraftIdState(draft.draftId)
      saveLocal(draft, valuesRef.current)
      await localQueueRef.current
    } while (revision !== revisionRef.current)
    setStatus('saving')
    const savedRemotely = await queueCloudSave(
      draft,
      valuesRef.current,
      generationRef.current,
      revision
    )
    return { savedRemotely }
  }, [buildDraft, queueCloudSave, saveLocal, userId])

  const clearDraft = useCallback(async () => {
    if (!identityRef.current || !userId) return
    if (timerRef.current) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    await cloudQueueRef.current.catch(() => {})
    await deleteRemoteFormDraft(userId, module, scope)
    await configRef.current.onClear?.(currentDraftRef.current)
    removeLocalFormDraft(userId, module, scope)
    currentDraftRef.current = null
    setDraftIdState('')
    setStatus('idle')
  }, [module, scope, userId])

  useLayoutEffect(() => {
    const previousDraft = currentDraftRef.current
    const previousValues = valuesRef.current
    const previousGeneration = generationRef.current
    const previousRevision = revisionRef.current
    if (timerRef.current) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (previousDraft) {
      const finalDraft = buildDraft(previousValues)
      currentDraftRef.current = finalDraft
      saveLocal(finalDraft, previousValues)
      queueCloudSave(finalDraft, previousValues, previousGeneration, previousRevision)
        .catch((error) => console.warn('A form draft could not be synced to Supabase:', error.message))
    }
    const generation = generationRef.current + 1
    generationRef.current = generation
    touchedRef.current = false
    revisionRef.current = 0
    currentDraftRef.current = null
    valuesRef.current = initialValues
    setValuesState(initialValues)
    setDraftIdState('')
    setStatus('idle')
    setReady(false)
    if (!identity) return undefined

    const restoreSequence = restoreSequenceRef.current + 1
    restoreSequenceRef.current = restoreSequence
    const restore = async () => {
      const localDraft = readLocalFormDraft(userId, module, scope)
      let remoteDraft = null
      if (supabase) {
        try {
          remoteDraft = await loadRemoteFormDraft(userId, module, scope)
        } catch (error) {
          console.warn('The cloud form draft could not be restored:', error.message)
        }
      }
      if (
        generationRef.current !== generation ||
        restoreSequenceRef.current !== restoreSequence
      ) return
      const selectedDraft = remoteDraft && timestamp(remoteDraft) > timestamp(localDraft)
        ? remoteDraft
        : localDraft
      if (selectedDraft?.payload) {
        let restoredValues = selectedDraft.payload
        try {
          restoredValues = await configRef.current.deserializeValues(selectedDraft.payload, selectedDraft)
        } catch (error) {
          console.warn('A saved form draft could not be fully restored:', error.message)
        }
        if (
          generationRef.current !== generation ||
          restoreSequenceRef.current !== restoreSequence ||
          touchedRef.current
        ) return
        setDraft(selectedDraft, restoredValues)
        writeLocalFormDraft(selectedDraft)
        setStatus(selectedDraft === remoteDraft ? 'saved' : 'local')
        setReady(true)
        if (selectedDraft === localDraft && supabase) {
          queueCloudSave(selectedDraft, restoredValues, generation, revisionRef.current)
            .catch((error) => console.warn('A local form draft could not be synced to Supabase:', error.message))
        }
        return
      }
      setReady(true)
    }
    restore()

    return undefined
  }, [identity, module, scope, userId, setDraft, buildDraft, saveLocal, queueCloudSave])

  useEffect(() => {
    if (!identity) return undefined
    const flush = () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
      if (!currentDraftRef.current) return
      const draft = buildDraft(valuesRef.current)
      currentDraftRef.current = draft
      saveLocal(draft, valuesRef.current)
      queueCloudSave(draft, valuesRef.current, generationRef.current, revisionRef.current)
        .catch((error) => {
          console.warn('A form draft could not be synced to Supabase:', error.message)
          setStatus('local')
        })
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      flush()
    }
  }, [identity, buildDraft, queueCloudSave, saveLocal])

  return { values, setValues, draftId, status, ready, saveDraftNow, clearDraft }
}

export default usePersistentFormDraft
