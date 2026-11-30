const STATUS_TEXT = {
  saving: 'Saving draft…',
  saved: 'All changes saved.',
  local: 'Saved on this device. Cloud sync will retry.',
  error: 'Draft storage is unavailable.',
}

const DraftSaveStatus = ({ status }) => status && status !== 'idle'
  ? <p className="mr-auto text-xs text-muted" role="status" aria-live="polite">{STATUS_TEXT[status] || ''}</p>
  : null

export default DraftSaveStatus
