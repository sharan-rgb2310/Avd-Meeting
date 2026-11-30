import { useEffect, useState } from 'react'
import Modal from '../ui/Modal'
import Button from '../ui/Button'
import Input from '../ui/Input'
import Select from '../ui/Select'
import Textarea from '../ui/Textarea'
import DraftSaveStatus from '../common/DraftSaveStatus'
import usePersistentFormDraft from '../../hooks/usePersistentFormDraft'
import { useToast } from '../../context/ToastContext'
import { COMPANY_STATUSES, INDUSTRIES } from '../../data/seedData'
import { isEmail, required } from '../../utils/validators'

const EMPTY = {
  name: '', industry: 'Technology', status: 'Prospect', contactName: '',
  email: '', phone: '', website: '', location: '', notes: '',
}

const CompanyFormModal = ({ open, onClose, onSubmit, company, userId }) => {
  const { toast } = useToast()
  const draft = usePersistentFormDraft({
    module: 'companies',
    scope: company ? `edit:${company.id}` : 'create',
    userId,
    enabled: open,
    initialValues: company ? { ...EMPTY, ...company } : EMPTY,
  })
  const { values, setValues } = draft
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) {
      setErrors({})
      setSaving(false)
    }
  }, [open, company?.id])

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
    if (required(values.name)) next.name = 'Enter the company name.'
    if (required(values.contactName)) next.contactName = 'Enter a primary contact.'
    if (required(values.email)) next.email = 'Enter a contact email.'
    else if (!isEmail(values.email)) next.email = 'Enter a valid email address.'
    setErrors(next)
    if (Object.keys(next).length) return
    setSaving(true)
    try {
      await onSubmit(values, draft.draftId)
      await draft.clearDraft()
      onClose()
    } catch (error) {
      toast(error.message || 'The company could not be saved to the cloud. Your draft is retained.', 'warning')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={company ? 'Edit company' : 'Create company'}
      description={company ? 'Update the organization record.' : 'Add a customer or prospect organization.'}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <DraftSaveStatus status={draft.status} />
          <Button variant="secondary" disabled={!draft.ready} loading={saving} onClick={saveDraft}>Save draft</Button>
          <Button disabled={!draft.ready} loading={saving} onClick={submit}>{company ? 'Save changes' : 'Create company'}</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {!draft.ready ? <p className="hint sm:col-span-2">Restoring your draft…</p> : null}
        <fieldset disabled={!draft.ready || saving} className="contents">
        <Input label="Company name" value={values.name} onChange={set('name')} error={errors.name} placeholder="ABC Technologies" containerClassName="sm:col-span-2" />
        <Select label="Industry" value={values.industry} onChange={set('industry')} options={INDUSTRIES} />
        <Select label="Status" value={values.status} onChange={set('status')} options={COMPANY_STATUSES} />
        <Input label="Primary contact" value={values.contactName} onChange={set('contactName')} error={errors.contactName} placeholder="Priya Raman" />
        <Input label="Email" type="email" value={values.email} onChange={set('email')} error={errors.email} placeholder="contact@company.com" />
        <Input label="Phone" value={values.phone} onChange={set('phone')} placeholder="+1 415 555 0132" />
        <Input label="Website" value={values.website} onChange={set('website')} placeholder="company.com" />
        <Input label="Location" value={values.location} onChange={set('location')} placeholder="San Francisco, CA" containerClassName="sm:col-span-2" />
        <div className="sm:col-span-2">
          <Textarea label="Notes" value={values.notes} onChange={set('notes')} placeholder="Context the team should know about this account." />
        </div>
        </fieldset>
      </div>
    </Modal>
  )
}

export default CompanyFormModal
