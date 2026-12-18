import { useEffect, useState } from 'react'
import { Pencil, Send, Trash2 } from 'lucide-react'
import Button from '../ui/Button'
import Textarea from '../ui/Textarea'
import ConfirmDialog from '../common/ConfirmDialog'
import { useToast } from '../../context/ToastContext'

const formatTimestamp = (value) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

const ActionProgress = ({ item, currentUserId, onSubmit, onEdit, onDelete, openUpdates = false }) => {
  const { toast } = useToast()
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [composerOpen, setComposerOpen] = useState(false)
  const [updatesOpen, setUpdatesOpen] = useState(openUpdates)
  const [editingId, setEditingId] = useState(null)
  const [editMessage, setEditMessage] = useState('')
  const [pendingDelete, setPendingDelete] = useState(null)
  const updates = Array.isArray(item.progressUpdates) ? [...item.progressUpdates].reverse() : []

  useEffect(() => {
    if (openUpdates) setUpdatesOpen(true)
  }, [openUpdates])

  const submit = async (event) => {
    event.preventDefault()
    const text = message.trim()
    if (!text || saving) return

    setSaving(true)
    try {
      await onSubmit(item, text)
      setMessage('')
      setComposerOpen(false)
      setUpdatesOpen(true)
      toast('Update saved.')
    } catch (error) {
      toast(error.message || 'The update could not be saved.', 'warning')
    } finally {
      setSaving(false)
    }
  }

  const beginEdit = (update) => {
    setEditingId(update.id)
    setEditMessage(update.message)
  }

  const saveEdit = async (event, update) => {
    event.preventDefault()
    const text = editMessage.trim()
    if (!text || saving) return

    setSaving(true)
    try {
      await onEdit(item, update.id, text)
      setEditingId(null)
      setEditMessage('')
      toast('Update edited.')
    } catch (error) {
      toast(error.message || 'The update could not be edited.', 'warning')
    } finally {
      setSaving(false)
    }
  }

  const confirmDelete = async () => {
    if (!pendingDelete || saving) return

    setSaving(true)
    try {
      await onDelete(item, pendingDelete.id)
      setPendingDelete(null)
      toast('Update deleted.')
    } catch (error) {
      toast(error.message || 'The update could not be deleted.', 'warning')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section
      className={
        composerOpen
          ? 'absolute inset-0 z-30 flex flex-col rounded-xl border border-brand bg-white p-3 shadow-pop'
          : 'mt-2 border-t border-line pt-2'
      }
      aria-label={`Updates for ${item.title}`}
    >
      {composerOpen && (
        <form onSubmit={submit} className="flex h-full flex-col">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-ink">Add update</h4>
          </div>
          <Textarea
            label=""
            rows={4}
            maxLength={500}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="Share the current progress or completed work…"
            disabled={saving}
            className="mt-3 resize-none"
          />
          <div className="mt-auto flex justify-end gap-2 pt-3">
            <Button
              type="button"
              size="xs"
              variant="secondary"
              disabled={saving}
              onClick={() => {
                setMessage('')
                setComposerOpen(false)
              }}
            >
              Cancel
            </Button>
            <Button type="submit" size="xs" icon={Send} loading={saving} disabled={!message.trim()}>
              Submit
            </Button>
          </div>
        </form>
      )}
      {!composerOpen && (
        <>
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              size="xs"
              variant="secondary"
              aria-expanded={updatesOpen}
              onClick={() => setUpdatesOpen((open) => !open)}
            >
              {updatesOpen ? 'Hide Updates' : `View Updates (${updates.length})`}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              onClick={() => setComposerOpen(true)}
            >
              Add Update
            </Button>
          </div>
          {updatesOpen && (updates.length ? (
            <ul className="mt-1.5 space-y-2">
          {updates.map((update) => (
            <li key={update.id} className="rounded-lg bg-slate-50 px-3 py-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-xs font-medium text-ink">{update.userName || 'Workspace user'}</span>
                  <time dateTime={update.createdAt} className="text-[11px] text-muted">
                    {formatTimestamp(update.createdAt)}
                  </time>
                </div>
                {String(update.userId || '') === String(currentUserId || '') && (
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => beginEdit(update)}
                      aria-label={`Edit update by ${update.userName || 'you'}`}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium text-brand hover:bg-brand-50"
                    >
                      <Pencil size={12} aria-hidden="true" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(update)}
                      aria-label={`Delete update by ${update.userName || 'you'}`}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium text-danger hover:bg-red-50"
                    >
                      <Trash2 size={12} aria-hidden="true" />
                      Delete
                    </button>
                  </div>
                )}
              </div>
              {editingId === update.id ? (
                <form onSubmit={(event) => saveEdit(event, update)} className="mt-2 space-y-2">
                  <Textarea
                    label="Edit update"
                    rows={2}
                    maxLength={500}
                    value={editMessage}
                    onChange={(event) => setEditMessage(event.target.value)}
                    disabled={saving}
                    className="resize-none"
                  />
                  <div className="flex justify-end gap-2">
                    <Button type="button" size="xs" variant="secondary" disabled={saving} onClick={() => setEditingId(null)}>
                      Cancel
                    </Button>
                    <Button type="submit" size="xs" loading={saving} disabled={!editMessage.trim()}>
                      Save
                    </Button>
                  </div>
                </form>
              ) : (
                <p className="mt-1 whitespace-pre-line break-words text-xs leading-relaxed text-muted">{update.message}</p>
              )}
            </li>
          ))}
            </ul>
          ) : (
            <p className="mt-1.5 text-xs text-muted">No updates yet.</p>
          ))}

          <ConfirmDialog
            open={Boolean(pendingDelete)}
            onClose={() => setPendingDelete(null)}
            onConfirm={confirmDelete}
            title="Delete this update?"
            description={`This will remove your update from "${item.title}". This action cannot be undone.`}
            confirmLabel="Delete update"
            loading={saving}
          />
        </>
      )}
    </section>
  )
}

export default ActionProgress
