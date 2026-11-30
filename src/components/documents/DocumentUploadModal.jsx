import { useEffect, useRef, useState } from 'react'
import { Upload, File as FileIcon, X } from 'lucide-react'
import Modal from '../ui/Modal'
import Button from '../ui/Button'
import Input from '../ui/Input'
import Select from '../ui/Select'
import DraftSaveStatus from '../common/DraftSaveStatus'
import { DOCUMENT_TYPES } from '../../data/seedData'
import { documentTypeFor, getDraftFile, removeDraftFile, saveDraftFile } from '../../services/documentsService'
import usePersistentFormDraft from '../../hooks/usePersistentFormDraft'
import { useToast } from '../../context/ToastContext'
import { fileSize } from '../../utils/format'
import { required } from '../../utils/validators'
import { supabase } from '../../utils/supabase'
import {
  deleteDraftAttachment,
  downloadDraftAttachment,
  uploadDraftAttachment,
} from '../../services/formDraftService'

const EMPTY = { name: '', type: 'PDF', size: 0, meetingId: '', companyId: '', file: null, attachmentPath: '' }

const serializeValues = (values) => {
  const { file, ...metadata } = values
  return {
    ...metadata,
    fileName: file?.name || metadata.fileName || '',
    fileType: file?.type || metadata.fileType || '',
    size: file?.size ?? metadata.size ?? 0,
  }
}

const DocumentUploadModal = ({ open, onClose, onSubmit, meetings = [], companies = [], lockedMeetingId, userId }) => {
  const { toast } = useToast()
  const attachmentPathRef = useRef('')
  const meeting = meetings.find((item) => String(item.id) === String(lockedMeetingId))
  const initialValues = {
    ...EMPTY,
    meetingId: lockedMeetingId || '',
    companyId: meeting?.companyId || '',
  }
  const draft = usePersistentFormDraft({
    module: 'documents',
    scope: `upload:${lockedMeetingId || ''}`,
    userId,
    enabled: open,
    initialValues,
    serializeValues,
    deserializeValues: async (payload, savedDraft) => {
      let file = await getDraftFile(savedDraft.draftId)
      if (!file && payload.attachmentPath) {
        try {
          const blob = await downloadDraftAttachment(payload.attachmentPath)
          if (blob) file = new File([blob], payload.fileName || payload.name, { type: payload.fileType || blob.type })
        } catch (error) {
          console.warn('The cloud document draft attachment could not be restored:', error.message)
        }
      }
      attachmentPathRef.current = payload.attachmentPath || ''
      return {
        ...EMPTY,
        ...payload,
        file,
      }
    },
    onLocalSave: (savedDraft, values) => values.file
      ? saveDraftFile(savedDraft.draftId, values.file)
      : removeDraftFile(savedDraft.draftId),
    prepareCloudDraft: async (savedDraft, values) => {
      if (!supabase) return savedDraft
      if (!values.file) {
        const path = attachmentPathRef.current
        if (path && path !== values.attachmentPath) {
          await deleteDraftAttachment(path)
          attachmentPathRef.current = ''
        }
        return savedDraft
      }
      const fingerprint = `${values.file.name}:${values.file.size}:${values.file.lastModified}`
      if (savedDraft.payload.attachmentPath && savedDraft.payload.attachmentFingerprint === fingerprint) {
        attachmentPathRef.current = savedDraft.payload.attachmentPath
        return savedDraft
      }
      const path = await uploadDraftAttachment(savedDraft.userId, savedDraft.draftId, values.file)
      attachmentPathRef.current = path
      return {
        ...savedDraft,
        payload: { ...savedDraft.payload, attachmentPath: path, attachmentFingerprint: fingerprint },
      }
    },
    onClear: async (savedDraft) => {
      const path = attachmentPathRef.current || savedDraft?.payload?.attachmentPath
      await deleteDraftAttachment(path)
      if (savedDraft?.draftId) await removeDraftFile(savedDraft.draftId)
      attachmentPathRef.current = ''
    },
  })
  const { values, setValues } = draft
  const [errors, setErrors] = useState({})
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const fileRef = useRef(null)

  useEffect(() => {
    if (open) {
      setErrors({})
      setNotice('')
      setSaving(false)
    }
  }, [open, lockedMeetingId])

  const set = (key) => (e) => {
    const value = e?.target ? e.target.value : e
    setValues((v) => {
      if (key === 'meetingId') {
        const meeting = meetings.find((m) => m.id === value)
        return { ...v, meetingId: value, companyId: meeting?.companyId || v.companyId }
      }
      return { ...v, [key]: value }
    })
    setErrors((prev) => ({ ...prev, [key]: undefined }))
  }

  const pickFile = (file) => {
    if (!file) return
    setValues((v) => ({
      ...v,
      file,
      name: file.name,
      type: documentTypeFor(file.name),
      size: file.size,
    }))
    setErrors((prev) => ({ ...prev, name: undefined, file: undefined }))
    setNotice(supabase
      ? 'File access is limited to you and users who can access its linked meeting.'
      : 'File will be stored in this browser and available to preview and download here.')
  }

  const saveDraft = async () => {
    setSaving(true)
    try {
      const { savedRemotely } = await draft.saveDraftNow()
      toast(savedRemotely ? 'Draft saved.' : 'Draft saved on this device.', 'info')
      onClose()
    } catch (error) {
      toast(`Draft saved on this device, but cloud sync failed: ${error.message}`, 'warning')
    } finally {
      setSaving(false)
    }
  }

  const submit = async () => {
    const next = {}
    if (required(values.name)) next.name = 'Choose a file or enter a document name.'
    if (!values.file) next.file = 'Select the file again to upload this document.'
    setErrors(next)
    if (Object.keys(next).length) return
    setSaving(true)
    try {
      await onSubmit(values, draft.draftId)
      await draft.clearDraft()
      onClose()
    } catch (error) {
      toast(error.message || 'The document could not be uploaded. Your draft is retained.', 'warning')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Upload document"
      description={supabase
        ? 'Attach a file to a meeting and share it only with its participants.'
        : 'Attach a file to a meeting. Files stay in this browser.'}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <DraftSaveStatus status={draft.status} />
          <Button variant="secondary" disabled={!draft.ready} onClick={saveDraft} loading={saving}>Save draft</Button>
          <Button disabled={!draft.ready} onClick={submit} loading={saving}>Upload document</Button>
        </>
      }
    >
      <div className="space-y-4">
        {!draft.ready ? <p className="hint">Restoring your draft…</p> : null}
        <fieldset disabled={!draft.ready || saving} className="contents">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-line bg-slate-50/60 px-4 py-8 transition-colors hover:border-brand hover:bg-brand-50/40"
        >
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white text-brand shadow-card">
            <Upload size={18} aria-hidden="true" />
          </span>
          <span className="text-[13px] font-medium text-ink">Choose a file</span>
          <span className="text-xs text-muted">PDF, DOCX, XLSX, PPTX, PNG, JPG or MP4</span>
        </button>
        {errors.file && <p className="text-xs text-danger">{errors.file}</p>}
        <input
          ref={fileRef}
          type="file"
          className="sr-only"
          onChange={(e) => pickFile(e.target.files?.[0])}
          accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.png,.jpg,.jpeg,.mp4,.mov"
        />

        {values.name && (
          <div className="flex items-center gap-3 rounded-xl border border-line bg-white px-3.5 py-3">
            <FileIcon size={16} className="text-brand" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-ink">{values.name}</p>
              <p className="text-xs text-muted">
                {values.type} · {fileSize(values.size)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setValues((v) => ({ ...v, file: null, name: '', size: 0, attachmentPath: '' }))
              }}
              aria-label="Remove selected file"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-ink"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {notice && <p className="hint">{notice}</p>}

        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Document name" value={values.name} onChange={set('name')} error={errors.name} placeholder="Q3_Strategy.pdf" containerClassName="sm:col-span-2" />
          <Select label="Type" value={values.type} onChange={set('type')} options={DOCUMENT_TYPES} />
          <Select label="Meeting" value={values.meetingId} onChange={set('meetingId')} placeholder="No meeting" options={meetings.map((m) => ({ value: m.id, label: m.title }))} disabled={Boolean(lockedMeetingId)} />
          <Select label="Company" value={values.companyId} onChange={set('companyId')} placeholder="No company" options={companies.map((c) => ({ value: c.id, label: c.name }))} containerClassName="sm:col-span-2" />
        </div>
        </fieldset>
      </div>
    </Modal>
  )
}

export default DocumentUploadModal
