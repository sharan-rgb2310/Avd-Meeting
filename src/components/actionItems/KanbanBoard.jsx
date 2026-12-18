import { MoreHorizontal, Trash2, Edit, UserCheck, ArrowRightLeft, Inbox } from 'lucide-react'
import { useRef } from 'react'
import Avatar from '../ui/Avatar'
import PriorityBadge from '../ui/PriorityBadge'
import Dropdown, { DropdownDivider, DropdownItem } from '../ui/Dropdown'
import Select from '../ui/Select'
import ActionProgress from './ActionProgress'
import { ACTION_STATUSES } from '../../data/seedData'
import { cx, relativeDay, todayKey } from '../../utils/format'

const COLUMN_STYLES = {
  Remarks: { header: 'text-brand-700', chip: 'bg-brand-50 text-brand-700', bar: 'bg-brand' },
  'In Progress': { header: 'text-cyan-700', chip: 'bg-cyan-50 text-cyan-700', bar: 'bg-cyan' },
  Review: { header: 'text-brand-700', chip: 'bg-brand-50 text-brand-700', bar: 'bg-brand' },
  Blocked: { header: 'text-danger', chip: 'bg-red-50 text-danger', bar: 'bg-danger' },
  Done: { header: 'text-emerald-700', chip: 'bg-emerald-50 text-emerald-700', bar: 'bg-success' },
}

const BOARD_COLUMNS = ACTION_STATUSES

const ActionCard = ({ item, meeting, company, assignee, currentUserId, onEdit, onDelete, onMove, onAssign, onProgressUpdate, onProgressEdit, onProgressDelete, openUpdates, draggable, onDragStart }) => {
  const overdue = item.status !== 'Done' && item.dueDate < todayKey()
  const canManage = !item.workspaceOwnerId || item.workspaceOwnerId === currentUserId
  const remarks = item.remarks ?? item.description
  return (
    <div className="relative">
      <article
        draggable={draggable}
        onDragStart={(e) => onDragStart?.(e, item)}
        className="rounded-xl border border-line bg-white p-2.5 shadow-card transition-shadow hover:shadow-pop"
      >
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-[13px] font-medium leading-snug text-ink">{item.title}</h3>
          {canManage && (
            <Dropdown
              trigger={({ toggle }) => (
                <button type="button" onClick={toggle} aria-label={`Actions for ${item.title}`} className="rounded-lg p-1 text-muted hover:bg-slate-100 hover:text-ink">
                  <MoreHorizontal size={15} />
                </button>
              )}
            >
              {({ close }) => (
                <>
                  <DropdownItem icon={Edit} onClick={() => { close(); onEdit(item) }}>
                    Edit item
                  </DropdownItem>
                  <DropdownItem icon={UserCheck} onClick={() => { close(); onAssign(item) }}>
                    Reassign
                  </DropdownItem>
                  {onDelete && (
                    <>
                      <DropdownDivider />
                      <DropdownItem icon={Trash2} tone="danger" onClick={() => { close(); onDelete(item) }}>
                        Delete item
                      </DropdownItem>
                    </>
                  )}
                </>
              )}
            </Dropdown>
          )}
        </div>

        {remarks && <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted">{remarks}</p>}

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <PriorityBadge priority={item.priority} />
          <span className={cx('text-xs', overdue ? 'font-medium text-danger' : 'text-muted')}>
            {overdue ? 'Overdue · ' : 'Due '}
            {relativeDay(item.dueDate)}
          </span>
        </div>

        {(meeting || company) && (
          <p className="mt-2 truncate text-xs text-muted">
            {[meeting?.title, company?.name].filter(Boolean).join(' · ')}
          </p>
        )}

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-2.5">
          <span className="flex min-w-0 items-center gap-2">
            <Avatar name={assignee?.name || 'Unassigned'} size="xs" />
            <span className="truncate text-xs text-muted">{assignee?.name || 'Unassigned'}</span>
          </span>
          <Select
            size="sm"
            value={item.status === 'To Do' ? 'In Progress' : item.status}
            onChange={(e) => onMove(item, e.target.value)}
            options={ACTION_STATUSES}
            aria-label={`Status for ${item.title}`}
            className="h-7 w-[118px] text-xs"
          />
        </div>
      </article>
      <ActionProgress
        item={item}
        currentUserId={currentUserId}
        onSubmit={onProgressUpdate}
        onEdit={onProgressEdit}
        onDelete={onProgressDelete}
        openUpdates={openUpdates}
      />
    </div>
  )
}

const KanbanBoard = ({ items, meetings, companies, users, currentUserId, onEdit, onDelete, onMove, onAssign, onProgressUpdate, onProgressEdit, onProgressDelete, openUpdatesActionId, onCreate }) => {
  const byId = (list, id) => list.find((x) => x.id === id)
  const boardRef = useRef(null)
  const columnRefs = useRef({})

  const handleDrop = (e, column) => {
    e.preventDefault()
    const id = e.dataTransfer.getData('text/plain')
    const item = items.find((i) => i.id === id)
    const status = column
    if (item && item.status !== status) onMove(item, status)
  }

  return (
    <div ref={boardRef} className="grid grid-flow-col auto-cols-[272px] gap-4 overflow-x-auto pb-2 scroll-smooth sm:auto-cols-[minmax(272px,1fr)]">
      {BOARD_COLUMNS.map((column) => {
        const status = column
        const columnItems = items.filter((i) =>
          (i.status === 'To Do' ? 'In Progress' : i.status) === status
        )
        const style = COLUMN_STYLES[column]
        return (
          <section
            key={column}
            ref={(element) => { columnRefs.current[column] = element }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => handleDrop(e, column)}
            className="scroll-mx-4 flex flex-col rounded-xl border border-line bg-slate-50/60"
            aria-label={`${column} column`}
          >
            <div className="flex items-center gap-2 border-b border-line px-3.5 py-3">
              <span className={cx('h-2 w-2 rounded-full', style.bar)} aria-hidden="true" />
              <h2 className={cx('text-[13px] font-semibold', style.header)}>
                {column === 'Remarks' ? (
                  <button
                    type="button"
                    onClick={() => {
                      const board = boardRef.current
                      const remarksColumn = columnRefs.current.Remarks
                      if (board && remarksColumn) {
                        board.scrollTo({
                          left: remarksColumn.offsetLeft - board.offsetLeft,
                          behavior: 'smooth',
                        })
                      }
                    }}
                    className="rounded-sm focus:outline-none focus:ring-2 focus:ring-brand/25"
                  >
                    {column}
                  </button>
                ) : column}
              </h2>
              <span className={cx('rounded-full px-1.5 text-[11px] font-medium', style.chip)}>{columnItems.length}</span>
            </div>
            <div className="flex-1 space-y-2.5 p-3">
              {columnItems.length === 0 ? (
                <button
                  type="button"
                  onClick={onCreate}
                  className="flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed border-line px-3 py-8 text-center transition-colors hover:border-brand hover:bg-white"
                >
                  <Inbox size={18} className="text-slate-400" aria-hidden="true" />
                  <span className="text-xs text-muted">Nothing here. Add an item.</span>
                </button>
              ) : (
                columnItems.map((item) => (
                  <ActionCard
                    key={item.id}
                    item={item}
                    draggable
                    onDragStart={(e, dragged) => e.dataTransfer.setData('text/plain', dragged.id)}
                    meeting={byId(meetings, item.meetingId)}
                    company={byId(companies, item.companyId)}
                    assignee={byId(users, item.assigneeId)}
                    currentUserId={currentUserId}
                    onEdit={onEdit}
                    onDelete={onDelete}
                    onMove={onMove}
                    onAssign={onAssign}
                    onProgressUpdate={onProgressUpdate}
                    onProgressEdit={onProgressEdit}
                    onProgressDelete={onProgressDelete}
                    openUpdates={String(item.id) === String(openUpdatesActionId || '')}
                  />
                ))
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}

export default KanbanBoard
