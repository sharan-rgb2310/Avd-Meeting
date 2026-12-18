import { useEffect, useState } from 'react'
import Modal from '../ui/Modal'
import Button from '../ui/Button'
import Input from '../ui/Input'
import Select from '../ui/Select'
import Textarea from '../ui/Textarea'
import DraftSaveStatus from '../common/DraftSaveStatus'
import usePersistentFormDraft from '../../hooks/usePersistentFormDraft'
import { useToast } from '../../context/ToastContext'
import { ACTION_STATUSES, PRIORITIES } from '../../data/seedData'
import { required } from '../../utils/validators'
import { todayKey } from '../../utils/format'
import { getMeetingParticipantIds } from '../../utils/meetingAccess'

const EMPTY = {
  title: '', remarks: '', status: 'In Progress', priority: 'Medium',
  dueDate: todayKey(), meetingId: '', companyId: '', assigneeId: '',
}

const ActionItemFormModal = ({ open, onClose, onSubmit, item, meetings = [], companies = [], users = [], lockedMeetingId, lockedCompanyId, userId }) => {
  const { toast } = useToast()
  const { description: legacyDescription, ...itemValues } = item || {}
  const draft = usePersistentFormDraft({
    module: 'actionItems',
    scope: item ? `edit:${item.id}` : `create:${lockedMeetingId || ''}:${lockedCompanyId || ''}`,
    userId,
    enabled: open,
    initialValues: {
      ...EMPTY,
      ...itemValues,
      remarks: item?.remarks ?? legacyDescription ?? '',
      meetingId: item?.meetingId || lockedMeetingId || '',
      companyId: item?.companyId || lockedCompanyId || '',
    },
    deserializeValues: async (payload) => {
      const { description: legacyDescription, ...draftValues } = payload || {}
      return {
        ...EMPTY,
        ...draftValues,
        remarks: draftValues.remarks ?? legacyDescription ?? '',
      }
    },
  })
  const { values, setValues } = draft
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) {
      setErrors({})
      setSaving(false)
    }
  }, [open, item?.id])

  const set = (key) => (e) => {
    const value = e?.target ? e.target.value : e
    setValues((v) => {
      if (key === 'meetingId') {
        const meeting = meetings.find((m) => m.id === value)
        const participantIds = getMeetingParticipantIds(meeting)
        const assigneeId = meeting && !participantIds.includes(String(v.assigneeId)) ? '' : v.assigneeId
        return { ...v, meetingId: value, companyId: meeting?.companyId || v.companyId, assigneeId }
      }
      return { ...v, [key]: value }
    })
    setErrors((prev) => ({ ...prev, [key]: undefined }))
  }

  const selectedMeeting = meetings.find((meeting) => String(meeting.id) === String(values.meetingId))
  const meetingParticipantIds = getMeetingParticipantIds(selectedMeeting)
  const assigneeUsers = selectedMeeting
    ? users.filter((user) => meetingParticipantIds.includes(String(user.id)))
    : users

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
    if (required(values.title)) next.title = 'Give the action item a title.'
    if (required(values.assigneeId)) next.assigneeId = 'Assign this to someone.'
    else if (selectedMeeting && !meetingParticipantIds.includes(String(values.assigneeId))) {
      next.assigneeId = 'Choose a participant from this meeting.'
    }
    if (required(values.dueDate)) next.dueDate = 'Set a due date.'
    setErrors(next)
    if (Object.keys(next).length) return
    setSaving(true)
    try {
      await onSubmit(values, draft.draftId)
      await draft.clearDraft()
      onClose()
    } catch (error) {
      toast(error.message || 'The action item could not be saved to the cloud. Your draft is retained.', 'warning')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={item ? 'Edit action item' : 'Create action item'}
      description={item ? 'Update the follow-up details.' : 'Capture a follow-up and give it an owner.'}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <DraftSaveStatus status={draft.status} />
          <Button variant="secondary" disabled={!draft.ready} loading={saving} onClick={saveDraft}>Save draft</Button>
          <Button disabled={!draft.ready} loading={saving} onClick={submit}>{item ? 'Save changes' : 'Create action item'}</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {!draft.ready ? <p className="hint sm:col-span-2">Restoring your draft…</p> : null}
        <fieldset disabled={!draft.ready || saving} className="contents">
        <Input label="Title" value={values.title} onChange={set('title')} error={errors.title} placeholder="Review Q3 sales report" containerClassName="sm:col-span-2" />
        <div className="sm:col-span-2">
          <Textarea label="Remarks" value={values.remarks} onChange={set('remarks')} placeholder="Add remarks or context for this action item." />
        </div>
        <Select
          label="Assignee"
          value={values.assigneeId}
          onChange={set('assigneeId')}
          error={errors.assigneeId}
          placeholder={selectedMeeting && assigneeUsers.length === 0 ? 'No meeting participants' : 'Select a person'}
          hint={selectedMeeting ? 'Only participants of this meeting can be assigned.' : undefined}
          options={assigneeUsers.map((u) => ({ value: u.id, label: u.name }))}
        />
        <Input label="Due date" type="date" value={values.dueDate} onChange={set('dueDate')} error={errors.dueDate} />
        <Select label="Priority" value={values.priority} onChange={set('priority')} options={PRIORITIES} />
        <Select label="Status" value={values.status} onChange={set('status')} options={ACTION_STATUSES} />
        <Select label="Meeting" value={values.meetingId} onChange={set('meetingId')} placeholder="No meeting" options={meetings.map((m) => ({ value: m.id, label: m.title }))} disabled={Boolean(lockedMeetingId)} />
        <Select label="Company" value={values.companyId} onChange={set('companyId')} placeholder="No company" options={companies.map((c) => ({ value: c.id, label: c.name }))} disabled={Boolean(lockedCompanyId)} />
        </fieldset>
      </div>
    </Modal>
  )
}

export default ActionItemFormModal
