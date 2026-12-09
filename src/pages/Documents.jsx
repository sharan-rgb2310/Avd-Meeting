import { useEffect, useMemo, useState } from 'react'
import { Download, Edit, Eye, FileText, MoreHorizontal, Trash2, Upload } from 'lucide-react'
import PageHeader from '../components/common/PageHeader'
import FilterBar from '../components/common/FilterBar'
import EmptyState from '../components/common/EmptyState'
import ConfirmDialog from '../components/common/ConfirmDialog'
import Card from '../components/ui/Card'
import Table from '../components/ui/Table'
import Button from '../components/ui/Button'
import Badge from '../components/ui/Badge'
import Modal from '../components/ui/Modal'
import Input from '../components/ui/Input'
import Avatar from '../components/ui/Avatar'
import Pagination from '../components/ui/Pagination'
import Dropdown, { DropdownDivider, DropdownItem } from '../components/ui/Dropdown'
import DocumentUploadModal from '../components/documents/DocumentUploadModal'
import DraftSaveStatus from '../components/common/DraftSaveStatus'
import { KEYS, getData } from '../services/storageService'
import { createDocument, getDocumentFile, isPreviewable, removeDocument, renameDocument } from '../services/documentsService'
import { persistFormSubmission } from '../services/formDraftService'
import usePersistentFormDraft from '../hooks/usePersistentFormDraft'
import useStore from '../hooks/useStore'
import useLoading from '../hooks/useLoading'
import usePagination from '../hooks/usePagination'
import { useToast } from '../context/ToastContext'
import { useAuth } from '../context/AuthContext'
import { DOCUMENT_TYPES } from '../data/seedData'
import { fileSize, formatDate, sortBy } from '../utils/format'
import { canDeleteRecords, canViewDocument } from '../utils/accessControl'

const TYPE_TONES = { PDF: 'red', DOCX: 'blue', XLSX: 'green', PPTX: 'orange', PNG: 'purple', JPG: 'purple', MP4: 'cyan' }

const Documents = () => {
  const { toast } = useToast()
  const { user } = useAuth()
  const loading = useLoading(360)

  const [documents] = useStore(() => getData(KEYS.documents, []))
  const [meetings] = useStore(() => getData(KEYS.meetings, []))
  const [companies] = useStore(() => getData(KEYS.companies, []))
  const [users] = useStore(() => getData(KEYS.users, []))

  const [search, setSearch] = useState('')
  const [meetingId, setMeetingId] = useState('')
  const [companyId, setCompanyId] = useState('')
  const [type, setType] = useState('')
  const [sort, setSort] = useState({ key: 'createdAt', dir: 'desc' })
  const [uploadOpen, setUploadOpen] = useState(false)
  const [renaming, setRenaming] = useState(null)
  const [previewing, setPreviewing] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [previewError, setPreviewError] = useState('')
  const [pendingDelete, setPendingDelete] = useState(null)
  const renameDraft = usePersistentFormDraft({
    module: 'documents',
    scope: renaming ? `rename:${renaming.id}` : 'rename:none',
    userId: user?.id,
    enabled: Boolean(renaming),
    initialValues: { name: renaming?.name || '' },
  })

  const meetingTitle = (id) => meetings.find((m) => m.id === id)?.title || '—'
  const companyName = (id) => companies.find((c) => c.id === id)?.name || '—'
  const uploaderName = (id) => users.find((u) => u.id === id)?.name || 'Unknown'
  const canManageDocument = (doc) =>
    ['Admin', 'Editor'].includes(user?.role) || !doc.workspaceOwnerId || doc.workspaceOwnerId === user?.id

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    const filtered = documents.filter((d) => {
      const meeting = meetings.find((itemMeeting) => String(itemMeeting.id) === String(d.meetingId))
      const matchesAccess = ['Admin', 'Editor'].includes(user?.role) || canViewDocument(d, meeting, user?.id)
      const matchesQuery = !q || [d.name, meetingTitle(d.meetingId), companyName(d.companyId)].some((v) => String(v).toLowerCase().includes(q))
      return matchesAccess && matchesQuery && (!meetingId || d.meetingId === meetingId) && (!companyId || d.companyId === companyId) && (!type || d.type === type)
    })
    return sortBy(filtered, sort.key, sort.dir)
  }, [documents, search, meetingId, companyId, type, sort, meetings, companies, user?.id, user?.role])

  const { page, setPage, totalPages, slice, pageSize, count } = usePagination(rows, 8)

  useEffect(() => {
    let active = true
    let objectUrl = ''
    setPreviewUrl(previewing?.dataUrl || '')
    setPreviewError('')
    if (previewing?.fileKey && !previewing.dataUrl) {
      getDocumentFile(previewing.fileKey)
        .then((file) => {
          if (!active) return
          if (!file) {
            setPreviewError('The file is not available in this browser. Upload it again to preview or download it.')
            return
          }
          objectUrl = URL.createObjectURL(file)
          setPreviewUrl(objectUrl)
        })
        .catch((error) => {
          if (active) setPreviewError(error.message || 'The file could not be opened.')
        })
    }
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [previewing])

  const hasFilters = Boolean(search || meetingId || companyId || type)
  const reset = () => {
    setSearch('')
    setMeetingId('')
    setCompanyId('')
    setType('')
  }

  const download = async (doc) => {
    try {
      const file = doc.fileKey ? await getDocumentFile(doc.fileKey) : null
      const blob = file || (doc.dataUrl ? await (await fetch(doc.dataUrl)).blob() : null)
      if (!blob) {
        toast('This document has no stored file to download. Upload the file again from this browser.', 'warning')
        return
      }
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = doc.name
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast('Download started.', 'info')
    } catch (error) {
      toast(error.message || 'The file could not be downloaded.', 'warning')
    }
  }

  const uploadDocument = async (values, draftId) => {
    const previousDocuments = getData(KEYS.documents, [])
    const document = await createDocument({ ...values, id: draftId, uploadedBy: user?.id }, user?.name)
    await persistFormSubmission(KEYS.documents, previousDocuments)
    toast('Document uploaded.')
    return document
  }

  const confirmDelete = async () => {
    if (!pendingDelete) return
    try {
      await removeDocument(pendingDelete.id)
      toast('Document deleted.')
      setPendingDelete(null)
    } catch (error) {
      toast(error.message || 'The document could not be deleted.', 'warning')
    }
  }

  const columns = [
    {
      key: 'name',
      header: 'Name',
      sortable: true,
      render: (row) => (
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand">
            <FileText size={15} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate font-medium text-ink">{row.name}</p>
            <p className="text-xs text-muted">{fileSize(row.size)}</p>
          </div>
        </div>
      ),
    },
    { key: 'meeting', header: 'Meeting', render: (row) => meetingTitle(row.meetingId) },
    { key: 'company', header: 'Company', render: (row) => <span className="text-muted">{companyName(row.companyId)}</span> },
    { key: 'type', header: 'Type', sortable: true, render: (row) => <Badge tone={TYPE_TONES[row.type] || 'blue'}>{row.type}</Badge> },
    {
      key: 'uploadedBy',
      header: 'Uploaded by',
      render: (row) => (
        <span className="flex items-center gap-2">
          <Avatar name={uploaderName(row.uploadedBy)} size="xs" />
          {uploaderName(row.uploadedBy)}
        </span>
      ),
    },
    { key: 'createdAt', header: 'Created at', sortable: true, render: (row) => <span className="text-muted">{formatDate(String(row.createdAt).slice(0, 10))}</span> },
    {
      key: 'actions',
      header: '',
      className: 'w-10 text-right',
      render: (row) => (
        <Dropdown
          trigger={({ toggle }) => (
            <button type="button" onClick={toggle} aria-label={`Actions for ${row.name}`} className="rounded-lg p-1.5 text-muted hover:bg-slate-100 hover:text-ink">
              <MoreHorizontal size={16} />
            </button>
          )}
        >
          {({ close }) => (
            <>
              <DropdownItem icon={Eye} onClick={() => { close(); setPreviewing(row) }}>
                Preview
              </DropdownItem>
              <DropdownItem icon={Download} onClick={() => { close(); download(row) }}>
                Download
              </DropdownItem>
              {canManageDocument(row) && (
                <>
                  <DropdownItem icon={Edit} onClick={() => { close(); setRenaming(row) }}>
                    Rename
                  </DropdownItem>
                  {canDeleteRecords(user?.role) && (
                    <>
                      <DropdownDivider />
                      <DropdownItem icon={Trash2} tone="danger" onClick={() => { close(); setPendingDelete(row) }}>
                        Delete
                      </DropdownItem>
                    </>
                  )}
                </>
              )}
            </>
          )}
        </Dropdown>
      ),
    },
  ]

  return (
    <div className="space-y-5">
      <PageHeader
        title="Meeting Documents"
        description="Store and manage all meeting related documents."
        actions={
          <Button icon={Upload} onClick={() => setUploadOpen(true)}>
            Upload document
          </Button>
        }
      />

      <Card>
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search documents…"
          canReset={hasFilters}
          onReset={reset}
          filters={[
            { key: 'meeting', placeholder: 'All meetings', value: meetingId, onChange: setMeetingId, options: meetings.map((m) => ({ value: m.id, label: m.title })) },
            { key: 'company', placeholder: 'All companies', value: companyId, onChange: setCompanyId, options: companies.map((c) => ({ value: c.id, label: c.name })) },
            { key: 'type', placeholder: 'All types', value: type, onChange: setType, options: DOCUMENT_TYPES },
          ]}
        />
        <Table
          columns={columns}
          rows={slice}
          loading={loading}
          sort={sort}
          onSortChange={setSort}
          emptyState={
            <EmptyState
              icon={FileText}
              title="No documents found"
              description={hasFilters ? 'No document matches these filters. Clear them to see everything.' : 'Upload the first document to keep meeting material in one place.'}
              actionLabel={hasFilters ? 'Clear filters' : 'Upload document'}
              onAction={() => (hasFilters ? reset() : setUploadOpen(true))}
            />
          }
        />
        {!loading && <Pagination page={page} totalPages={totalPages} onChange={setPage} count={count} pageSize={pageSize} />}
      </Card>

      <DocumentUploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        meetings={meetings}
        companies={companies}
        userId={user?.id}
        onSubmit={uploadDocument}
      />

      <Modal
        open={Boolean(renaming)}
        onClose={() => setRenaming(null)}
        title="Rename document"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRenaming(null)}>
              Cancel
            </Button>
            <DraftSaveStatus status={renameDraft.status} />
            <Button
              variant="secondary"
              disabled={!renameDraft.ready}
              onClick={async () => {
                try {
                  const { savedRemotely } = await renameDraft.saveDraftNow()
                  toast(savedRemotely ? 'Draft saved.' : 'Draft saved on this device.', 'info')
                  setRenaming(null)
                } catch (error) {
                  toast(`Draft saved on this device, but cloud sync failed: ${error.message}`, 'warning')
                }
              }}
            >
              Save draft
            </Button>
            <Button
              disabled={!renameDraft.ready}
              onClick={async () => {
                if (!renameDraft.values.name.trim()) return
                try {
                  const previousDocuments = getData(KEYS.documents, [])
                  renameDocument(renaming.id, renameDraft.values.name.trim())
                  await persistFormSubmission(KEYS.documents, previousDocuments)
                  await renameDraft.clearDraft()
                  toast('Document renamed.')
                  setRenaming(null)
                } catch (error) {
                  toast(error.message || 'The document could not be renamed. Your draft is retained.', 'warning')
                }
              }}
            >
              Save name
            </Button>
          </>
        }
      >
        <Input
          label="Document name"
          value={renameDraft.values.name}
          disabled={!renameDraft.ready}
          onChange={(e) => renameDraft.setValues((values) => ({ ...values, name: e.target.value }))}
        />
      </Modal>

      <Modal open={Boolean(previewing)} onClose={() => setPreviewing(null)} title={previewing?.name} size="lg">
        {previewing && isPreviewable(previewing) && previewUrl ? (
          previewing.type === 'MP4' ? (
            <video src={previewUrl} controls className="w-full rounded-xl" />
          ) : previewing.type === 'PDF' ? (
            <iframe src={previewUrl} title={previewing.name} className="h-[60vh] w-full rounded-xl border border-line" />
          ) : (
            <img src={previewUrl} alt={previewing.name} className="mx-auto max-h-[60vh] rounded-xl" />
          )
        ) : (
          <div className="rounded-xl border border-line bg-slate-50/70 px-5 py-10 text-center">
            <FileText size={24} className="mx-auto mb-3 text-muted" aria-hidden="true" />
            <p className="text-[13px] font-medium text-ink">
              {previewError ? 'File could not be opened' : isPreviewable(previewing) ? 'Loading file…' : 'Preview is not available for this document'}
            </p>
            <p className="mx-auto mt-1 max-w-sm text-xs text-muted">
              {previewError || 'This document is stored in this browser. Upload a PDF, image or video to preview it here.'}
            </p>
            <dl className="mx-auto mt-5 grid max-w-xs grid-cols-2 gap-y-2 text-left text-xs">
              <dt className="text-muted">Type</dt>
              <dd className="text-ink">{previewing?.type}</dd>
              <dt className="text-muted">Size</dt>
              <dd className="text-ink">{fileSize(previewing?.size)}</dd>
              <dt className="text-muted">Meeting</dt>
              <dd className="truncate text-ink">{meetingTitle(previewing?.meetingId)}</dd>
              <dt className="text-muted">Uploaded by</dt>
              <dd className="text-ink">{uploaderName(previewing?.uploadedBy)}</dd>
            </dl>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        title={`Delete ${pendingDelete?.name}?`}
        description="The document record is removed from its meeting and company."
        onConfirm={confirmDelete}
      />
    </div>
  )
}

export default Documents
