import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus } from 'lucide-react'
import PageHeader from '../components/common/PageHeader'
import FilterBar from '../components/common/FilterBar'
import Card from '../components/ui/Card'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import Select from '../components/ui/Select'
import ConfirmDialog from '../components/common/ConfirmDialog'
import LoadingSkeleton from '../components/common/LoadingSkeleton'
import KanbanBoard from '../components/actionItems/KanbanBoard'
import ActionItemFormModal from '../components/meetings/ActionItemFormModal'
import { KEYS, getData } from '../services/storageService'
import {
  addActionItemProgress, createActionItem, deleteActionItemProgress, editActionItemProgress,
  moveActionItem, removeActionItem, updateActionItem,
} from '../services/actionItemsService'
import { persistFormSubmission } from '../services/formDraftService'
import useStore from '../hooks/useStore'
import useLoading from '../hooks/useLoading'
import { useToast } from '../context/ToastContext'
import { useAuth } from '../context/AuthContext'
import { PRIORITIES } from '../data/seedData'
import { getMeetingParticipantIds } from '../utils/meetingAccess'
import { canDeleteRecords, canViewActionItem } from '../utils/accessControl'

const ActionItems = () => {
  const [searchParams] = useSearchParams()
  const updateActionId = searchParams.get('updates')
  const { toast } = useToast()
  const { user } = useAuth()
  const loading = useLoading(380)

  const [items] = useStore(() => getData(KEYS.actionItems, []))
  const [meetings] = useStore(() => getData(KEYS.meetings, []))
  const [companies] = useStore(() => getData(KEYS.companies, []))
  const [users] = useStore(() => getData(KEYS.users, []))

  const [search, setSearch] = useState('')
  const [meetingId, setMeetingId] = useState('')
  const [assigneeId, setAssigneeId] = useState('')
  const [priority, setPriority] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [pendingDelete, setPendingDelete] = useState(null)
  const [assigning, setAssigning] = useState(null)
  const [assignTo, setAssignTo] = useState('')

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter((i) => {
      const meeting = meetings.find((itemMeeting) => String(itemMeeting.id) === String(i.meetingId))
      const matchesAccess = ['Admin', 'Editor'].includes(user?.role) || canViewActionItem(i, meeting, user?.id)
      const matchesQuery = !q || [i.title, i.remarks, i.description].some((v) => String(v || '').toLowerCase().includes(q))
      return (
        matchesAccess &&
        matchesQuery &&
        (!meetingId || i.meetingId === meetingId) &&
        (!assigneeId || i.assigneeId === assigneeId) &&
        (!priority || i.priority === priority)
      )
    })
  }, [items, meetings, search, meetingId, assigneeId, priority, user?.id, user?.role])

  const hasFilters = Boolean(search || meetingId || assigneeId || priority)
  const reset = () => {
    setSearch('')
    setMeetingId('')
    setAssigneeId('')
    setPriority('')
  }

  const assigningMeeting = meetings.find((meeting) => String(meeting.id) === String(assigning?.meetingId || ''))
  const assignableUsers = assigningMeeting
    ? users.filter((person) => getMeetingParticipantIds(assigningMeeting).includes(String(person.id)))
    : users

  const save = async (values, draftId) => {
    const previousActionItems = getData(KEYS.actionItems, [])
    const existingDraftRecord = previousActionItems.find((item) => item.id === draftId)
    const isUpdate = Boolean(editing || existingDraftRecord)
    if (isUpdate) {
      updateActionItem(editing?.id || existingDraftRecord.id, values, user?.name)
    } else {
      createActionItem({ ...values, id: draftId }, user?.name, user?.id)
    }
    await persistFormSubmission(KEYS.actionItems, previousActionItems)
    toast(isUpdate ? 'Action item updated.' : 'Action item created.')
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Action Items"
        description="Track and manage action items from your meetings."
        actions={
          <Button icon={Plus} onClick={() => { setEditing(null); setFormOpen(true) }}>
            Create action item
          </Button>
        }
      />

      <Card>
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search action items…"
          canReset={hasFilters}
          onReset={reset}
          filters={[
            { key: 'meeting', placeholder: 'All meetings', value: meetingId, onChange: setMeetingId, options: meetings.map((m) => ({ value: m.id, label: m.title })) },
            { key: 'assignee', placeholder: 'All assignees', value: assigneeId, onChange: setAssigneeId, options: users.map((u) => ({ value: u.id, label: u.name })) },
            { key: 'priority', placeholder: 'All priorities', value: priority, onChange: setPriority, options: PRIORITIES },
          ]}
        />
        <p className="px-4 py-2.5 text-xs text-muted">
          Drag a card between columns, or change its status from the card. {filtered.length} of {items.length} items shown.
        </p>
      </Card>

      {loading ? (
        <LoadingSkeleton variant="kanban" />
      ) : (
        <KanbanBoard
          items={filtered}
          meetings={meetings}
          companies={companies}
          users={users}
          currentUserId={user?.id}
          onCreate={() => { setEditing(null); setFormOpen(true) }}
          onEdit={(item) => { setEditing(item); setFormOpen(true) }}
          onDelete={canDeleteRecords(user?.role) ? (item) => setPendingDelete(item) : undefined}
          onAssign={(item) => { setAssigning(item); setAssignTo(item.assigneeId) }}
          onMove={(item, status) => {
            moveActionItem(item.id, status, user?.name)
            toast(`Moved to ${status}.`, 'info')
          }}
          onProgressUpdate={async (item, message) => {
            const previousActionItems = getData(KEYS.actionItems, [])
            addActionItemProgress(item.id, message, user?.name, user?.id)
            await persistFormSubmission(KEYS.actionItems, previousActionItems)
          }}
          onProgressEdit={async (item, updateId, message) => {
            const previousActionItems = getData(KEYS.actionItems, [])
            editActionItemProgress(item.id, updateId, message, user?.name, user?.id)
            await persistFormSubmission(KEYS.actionItems, previousActionItems)
          }}
          onProgressDelete={async (item, updateId) => {
            const previousActionItems = getData(KEYS.actionItems, [])
            deleteActionItemProgress(item.id, updateId, user?.name, user?.id)
            await persistFormSubmission(KEYS.actionItems, previousActionItems)
          }}
          openUpdatesActionId={updateActionId}
        />
      )}

      <ActionItemFormModal
        open={formOpen}
        item={editing}
        userId={user?.id}
        onClose={() => { setFormOpen(false); setEditing(null) }}
        onSubmit={save}
        meetings={meetings}
        companies={companies}
        users={users}
      />

      <Modal
        open={Boolean(assigning)}
        onClose={() => setAssigning(null)}
        title="Reassign action item"
        description={assigning?.title}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAssigning(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                updateActionItem(assigning.id, { assigneeId: assignTo }, user?.name)
                toast('Action item reassigned.')
                setAssigning(null)
              }}
            >
              Reassign
            </Button>
          </>
        }
      >
        <Select
          label="Assignee"
          value={assignTo}
          onChange={(e) => setAssignTo(e.target.value)}
          placeholder={assigningMeeting && assignableUsers.length === 0 ? 'No meeting participants' : 'Select a person'}
          options={assignableUsers.map((u) => ({ value: u.id, label: `${u.name} · ${u.role}` }))}
        />
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        title={`Delete ${pendingDelete?.title}?`}
        description="The item is removed from the board and from its meeting."
        onConfirm={() => {
          removeActionItem(pendingDelete.id)
          toast('Action item deleted.')
          setPendingDelete(null)
        }}
      />
    </div>
  )
}

export default ActionItems
