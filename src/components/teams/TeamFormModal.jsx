import { useEffect, useState } from 'react'
import Modal from '../ui/Modal'
import Button from '../ui/Button'
import Input from '../ui/Input'
import Select from '../ui/Select'
import Textarea from '../ui/Textarea'
import MultiSelect from '../ui/MultiSelect'
import DraftSaveStatus from '../common/DraftSaveStatus'
import usePersistentFormDraft from '../../hooks/usePersistentFormDraft'
import { useToast } from '../../context/ToastContext'
import { DEPARTMENTS } from '../../data/seedData'
import { required } from '../../utils/validators'
import { availableTeamMembers } from '../../utils/teamHelpers'

const EMPTY = { name: '', department: 'Sales', leadId: '', memberIds: [], status: 'Active', description: '' }

const TeamFormModal = ({ open, onClose, onSubmit, team, teams = [], users = [], userId }) => {
  const { toast } = useToast()
  const draft = usePersistentFormDraft({
    module: 'teams',
    scope: team ? `edit:${team.id}` : 'create',
    userId,
    enabled: open,
    initialValues: team ? { ...EMPTY, ...team } : EMPTY,
  })
  const { values, setValues } = draft
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const memberUsers = availableTeamMembers(users, teams, team)

  useEffect(() => {
    if (open) {
      setErrors({})
      setSaving(false)
    }
  }, [open, team?.id])

  const set = (key) => (e) => {
    const value = e?.target ? e.target.value : e
    setValues((v) => ({ ...v, [key]: value }))
    setErrors((prev) => ({ ...prev, [key]: undefined }))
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
    if (required(values.name)) next.name = 'Enter a team name.'
    if (required(values.leadId)) next.leadId = 'Choose a team lead.'
    setErrors(next)
    if (Object.keys(next).length) return
    const memberIds = Array.from(new Set([...(values.memberIds || []), values.leadId]))
    setSaving(true)
    try {
      await onSubmit({ ...values, memberIds }, draft.draftId)
      await draft.clearDraft()
      onClose()
    } catch (error) {
      toast(error.message || 'The team could not be saved to the cloud. Your draft is retained.', 'warning')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={team ? 'Edit team' : 'Create team'}
      description={team ? 'Update the team and its members.' : 'Group people so meetings and action items roll up to a team.'}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <DraftSaveStatus status={draft.status} />
          <Button variant="secondary" disabled={!draft.ready} loading={saving} onClick={saveDraft}>Save draft</Button>
          <Button disabled={!draft.ready} loading={saving} onClick={submit}>{team ? 'Save changes' : 'Create team'}</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {!draft.ready ? <p className="hint sm:col-span-2">Restoring your draft…</p> : null}
        <fieldset disabled={!draft.ready || saving} className="contents">
        <Input label="Team name" value={values.name} onChange={set('name')} error={errors.name} placeholder="Direct Sales North America" containerClassName="sm:col-span-2" />
        <Select label="Department" value={values.department} onChange={set('department')} options={DEPARTMENTS} />
        <Select label="Team lead" value={values.leadId} onChange={set('leadId')} error={errors.leadId} placeholder="Select a lead" options={users.map((u) => ({ value: u.id, label: u.name }))} />
        <Select label="Status" value={values.status} onChange={set('status')} options={['Active', 'Inactive']} />
        <div className="sm:col-span-2">
          <MultiSelect
            label="Members"
            options={memberUsers.map((u) => ({ value: u.id, label: u.name, description: `${u.role} · ${u.department || 'No department'}` }))}
            value={values.memberIds || []}
            onChange={(ids) => setValues((v) => ({ ...v, memberIds: ids }))}
          />
        </div>
        <div className="sm:col-span-2">
          <Textarea label="Description" value={values.description} onChange={set('description')} placeholder="What this team owns." />
        </div>
        </fieldset>
      </div>
    </Modal>
  )
}

export default TeamFormModal
