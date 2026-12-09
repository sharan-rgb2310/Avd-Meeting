import { useMemo, useState } from 'react'
import { Ban, CheckCircle2, Copy, Edit, MoreHorizontal, Trash2, UserPlus, Users as UsersIcon } from 'lucide-react'
import PageHeader from '../components/common/PageHeader'
import FilterBar from '../components/common/FilterBar'
import EmptyState from '../components/common/EmptyState'
import ConfirmDialog from '../components/common/ConfirmDialog'
import Card from '../components/ui/Card'
import Table from '../components/ui/Table'
import Button from '../components/ui/Button'
import Badge from '../components/ui/Badge'
import Modal from '../components/ui/Modal'
import StatusBadge from '../components/ui/StatusBadge'
import Avatar from '../components/ui/Avatar'
import Pagination from '../components/ui/Pagination'
import Dropdown, { DropdownDivider, DropdownItem } from '../components/ui/Dropdown'
import UserFormModal from '../components/users/UserFormModal'
import { KEYS, getData } from '../services/storageService'
import {
  createUser,
  removeManagedUser,
  setUserBlocked,
  updateManagedUser,
  updateUser,
} from '../services/usersService'
import useStore from '../hooks/useStore'
import useLoading from '../hooks/useLoading'
import usePagination from '../hooks/usePagination'
import { useToast } from '../context/ToastContext'
import { useAuth } from '../context/AuthContext'
import { AUTH_METHODS, ROLES, USER_STATUSES } from '../data/seedData'
import { supabase } from '../utils/supabase'
import { sortBy, timeAgo } from '../utils/format'
import { canChangeRoles, canDeleteUsers, canManageUsers, normalizeRole } from '../utils/accessControl'

const ROLE_TONES = {
  Admin: 'purple', Manager: 'purple', Editor: 'cyan', User: 'blue', Guest: 'neutral',
}

const UsersPage = () => {
  const { toast } = useToast()
  const { user: currentUser } = useAuth()
  const loading = useLoading(340)

  const [users] = useStore(() => getData(KEYS.users, []))
  const [teams] = useStore(() => getData(KEYS.teams, []))

  const [search, setSearch] = useState('')
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const [authMethod, setAuthMethod] = useState('')
  const [sort, setSort] = useState({ key: 'name', dir: 'asc' })
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [pendingAdminAction, setPendingAdminAction] = useState(null)
  const [managingAccount, setManagingAccount] = useState(false)
  const [createdCredentials, setCreatedCredentials] = useState(null)
  const isAdmin = currentUser?.role === 'Admin'
  const canManage = canManageUsers(currentUser?.role)

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    const filtered = users.filter((u) => {
      const matchesQuery = !q || [u.name, u.email, u.pendingEmail, u.title].some((v) => String(v || '').toLowerCase().includes(q))
      return matchesQuery && (!role || normalizeRole(u.role) === role) && (!status || u.status === status) && (!authMethod || u.authMethod === authMethod)
    })
    return sortBy(filtered.map((user) => ({ ...user, role: normalizeRole(user.role) })), sort.key, sort.dir)
  }, [users, search, role, status, authMethod, sort])

  const { page, setPage, totalPages, slice, pageSize, count } = usePagination(rows, 8)
  const hasFilters = Boolean(search || role || status || authMethod)
  const reset = () => {
    setSearch('')
    setRole('')
    setStatus('')
    setAuthMethod('')
  }

  const copyCredentials = async () => {
    if (!createdCredentials) return
    try {
      await navigator.clipboard.writeText(
        `Email: ${createdCredentials.email}\nPassword: ${createdCredentials.password}`
      )
      toast('Credentials copied to clipboard.')
    } catch {
      toast('Credentials could not be copied. Please copy them manually.', 'warning')
    }
  }

  const columns = [
    {
      key: 'name',
      header: 'Name',
      sortable: true,
      render: (row) => (
        <div className="flex items-center gap-2.5">
          <Avatar name={row.name} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-medium text-ink">{row.name}</p>
            <p className="truncate text-xs text-muted">{row.title || teams.find((t) => t.id === row.teamId)?.name || '—'}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'email',
      header: 'Email',
      sortable: true,
      className: 'text-muted',
      render: (row) => row.pendingEmail
        ? (
          <div>
            <p>{row.email}</p>
            <p className="text-xs text-muted">Pending verification: {row.pendingEmail}</p>
          </div>
        )
        : row.email,
    },
    { key: 'role', header: 'Role', sortable: true, render: (row) => {
      const role = normalizeRole(row.role)
      return <Badge tone={ROLE_TONES[role]}>{role}</Badge>
    } },
    { key: 'status', header: 'Status', sortable: true, render: (row) => <StatusBadge status={row.status} kind="generic" /> },
    { key: 'authMethod', header: 'Auth method', render: (row) => <span className="text-muted">{row.authMethod}</span> },
    { key: 'lastSeen', header: 'Last seen', sortable: true, render: (row) => <span className="text-muted">{row.lastSeen ? timeAgo(row.lastSeen) : row.isAuthAccount ? '—' : 'Never'}</span> },
    {
      key: 'actions',
      header: '',
      className: 'w-10 text-right',
      render: (row) => {
        if (!canManage) return null
        const ownAccount = row.id === currentUser?.id
        const canManageAccount = isAdmin && row.isAuthAccount && !ownAccount
        const canBlockAccount = canManageAccount
        const canEditAccount = (!supabase || row.isAuthAccount) &&
          (ownAccount || isAdmin || normalizeRole(row.role) !== 'Admin')
        const canDeleteAccount = (isAdmin && (!supabase || (row.isAuthAccount && !ownAccount)))
          || (currentUser?.role === 'Manager'
            && !ownAccount
            && (!supabase || row.isAuthAccount)
            && normalizeRole(row.role) !== 'Admin')
        return (
          <Dropdown
            trigger={({ toggle }) => (
              <button type="button" onClick={toggle} aria-label={`Actions for ${row.name}`} className="rounded-lg p-1.5 text-muted hover:bg-slate-100 hover:text-ink">
                <MoreHorizontal size={16} />
              </button>
            )}
          >
            {({ close }) => (
              <>
                <DropdownItem
                  icon={Edit}
                  disabled={!canEditAccount}
                  title={!canEditAccount && !isAdmin
                    ? normalizeRole(row.role) === 'Admin'
                      ? 'Only an Admin can edit another Admin account.'
                      : currentUser?.role === 'Manager'
                        ? 'Managers can only edit authenticated accounts.'
                        : 'Editors cannot edit this account.'
                    : undefined}
                  onClick={() => { close(); setEditing(row); setFormOpen(true) }}
                >
                  {ownAccount ? 'Edit my account' : 'Edit'}
                </DropdownItem>
                {canBlockAccount && (
                  <>
                    <DropdownDivider />
                    <DropdownItem
                      icon={row.status === 'Inactive' ? CheckCircle2 : Ban}
                      onClick={() => {
                        close()
                        setPendingAdminAction({ user: row, action: row.status === 'Inactive' ? 'unblock' : 'block' })
                      }}
                    >
                      {row.status === 'Inactive' ? 'Unblock account' : 'Block account'}
                    </DropdownItem>
                  </>
                )}
                {canDeleteUsers(currentUser?.role) && (
                  <>
                    <DropdownDivider />
                    <DropdownItem
                      icon={Trash2}
                      tone="danger"
                      disabled={!canDeleteAccount}
                      title={canDeleteAccount ? undefined : currentUser?.role === 'Manager'
                        ? 'Managers cannot delete Admin accounts.'
                        : 'Auth accounts can only be deleted by an Admin.'}
                      onClick={() => { close(); setPendingAdminAction({ user: row, action: 'delete' }) }}
                    >
                      Delete
                    </DropdownItem>
                  </>
                )}
              </>
            )}
          </Dropdown>
        )
      },
    },
  ]

  return (
    <div className="space-y-5">
      <PageHeader
        title="Users"
        description={isAdmin
          ? 'View the shared directory and manage accounts, roles, and access.'
          : currentUser?.role === 'Manager'
            ? 'View the shared directory, add users, edit profiles, and delete user accounts.'
          : canManage
            ? 'View the shared directory, add users, and edit profiles.'
            : 'Browse the shared user directory.'}
        actions={
          canManage ? (
            <Button icon={UserPlus} onClick={() => { setEditing(null); setFormOpen(true) }}>
              Add user
            </Button>
          ) : null
        }
      />

      <Card>
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search users…"
          canReset={hasFilters}
          onReset={reset}
          filters={[
            { key: 'role', placeholder: 'All roles', value: role, onChange: setRole, options: ROLES },
            { key: 'status', placeholder: 'All status', value: status, onChange: setStatus, options: USER_STATUSES },
            { key: 'auth', placeholder: 'All auth methods', value: authMethod, onChange: setAuthMethod, options: AUTH_METHODS },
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
              icon={UsersIcon}
              title="No users found"
              description={hasFilters
                ? 'No user matches these filters.'
                : canManage
                  ? 'Invite your first teammate to the workspace.'
                  : 'No workspace users are available yet.'}
              actionLabel={hasFilters ? 'Clear filters' : canManage ? 'Add user' : undefined}
              onAction={() => (hasFilters ? reset() : canManage && setFormOpen(true))}
            />
          }
        />
        {!loading && <Pagination page={page} totalPages={totalPages} onChange={setPage} count={count} pageSize={pageSize} />}
      </Card>

      <UserFormModal
        open={formOpen}
        user={editing}
        selfEdit={Boolean(editing && editing.id === currentUser?.id)}
        cloudMode={Boolean(supabase)}
        canChangeRoles={canChangeRoles(currentUser?.role)}
        roleOptions={currentUser?.role === 'Manager' ? ['User', 'Guest'] : []}
        emailOnly={Boolean(editing && !isAdmin && normalizeRole(editing.role) === 'Admin')}
        emailReadOnly={Boolean(editing && !isAdmin && editing.id !== currentUser?.id)}
        teams={teams}
        existingEmails={users.map((u) => String(u.email || '').toLowerCase())}
        onClose={() => { setFormOpen(false); setEditing(null) }}
        onSubmit={async (values) => {
          try {
            if (editing) {
              const selfEdit = editing.id === currentUser?.id
              let result
              if (selfEdit) {
                const patch = { ...values }
                if (!canChangeRoles(currentUser?.role)) delete patch.role
                result = await updateUser(editing.id, patch)
              }
              else {
                const patch = { ...values }
                if (!canChangeRoles(currentUser?.role)) delete patch.role
                result = await updateManagedUser(editing.id, patch)
              }
              const successMessage = result?.emailChange?.status === 'pending_verification'
                ? `Email change pending verification for ${result.emailChange.email}. Confirm the links sent to both email addresses.`
                : selfEdit ? 'Your account was updated.' : 'User account updated.'
              if (result?.directorySyncError) {
                toast(`${successMessage} The Users table could not be refreshed: ${result.directorySyncError}`, 'warning')
              } else {
                toast(successMessage, result?.emailChange ? 'warning' : 'success')
              }
            } else {
              const result = await createUser(values)
              if (supabase) {
                setCreatedCredentials({ email: values.email.trim().toLowerCase(), password: values.password })
                if (result.directorySyncError) {
                  toast(`Account created, but the directory could not be refreshed: ${result.directorySyncError}`, 'warning')
                } else {
                  toast(`Account created for ${values.email}.`)
                }
              } else {
                toast('Local directory entry added.')
              }
            }
            setFormOpen(false)
            setEditing(null)
          } catch (error) {
            toast(error.message || 'The account could not be saved.', 'warning')
          }
        }}
      />

      <Modal
        open={Boolean(createdCredentials)}
        onClose={() => setCreatedCredentials(null)}
        title="User account created"
        description="The user can sign in now with these credentials."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreatedCredentials(null)}>
              Done
            </Button>
            <Button icon={Copy} onClick={copyCredentials}>
              Copy Credentials
            </Button>
          </>
        }
      >
        {createdCredentials && (
          <div className="space-y-3">
            <div className="rounded-xl border border-line bg-slate-50 px-4 py-3">
              <p className="text-xs font-medium text-muted">Email</p>
              <p className="mt-1 break-all text-sm text-ink">{createdCredentials.email}</p>
            </div>
            <div className="rounded-xl border border-line bg-slate-50 px-4 py-3">
              <p className="text-xs font-medium text-muted">Password</p>
              <p className="mt-1 break-all font-mono text-sm text-ink">{createdCredentials.password}</p>
            </div>
            <p className="text-xs text-muted">Share these credentials securely. This password will no longer be shown after you close this dialog.</p>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingAdminAction)}
        onClose={() => !managingAccount && setPendingAdminAction(null)}
        title={
          pendingAdminAction?.action === 'delete'
            ? `Permanently delete ${pendingAdminAction?.user.name}?`
            : pendingAdminAction?.action === 'block'
              ? `Block ${pendingAdminAction?.user.name}?`
              : `Unblock ${pendingAdminAction?.user.name}?`
        }
        description={
          pendingAdminAction?.action === 'delete'
            ? 'This permanently removes the Auth account and its private workspace records. It cannot be undone.'
            : pendingAdminAction?.action === 'block'
              ? 'This prevents sign-in and blocks access to protected workspace data. The account and its data are preserved, and you can unblock it later.'
              : 'This restores the user’s ability to sign in and access protected workspace data.'
        }
        confirmLabel={
          pendingAdminAction?.action === 'delete'
            ? 'Permanently delete'
            : pendingAdminAction?.action === 'block'
              ? 'Block account'
              : 'Unblock account'
        }
        loading={managingAccount}
        onConfirm={async () => {
          if (!pendingAdminAction) return
          setManagingAccount(true)
          try {
            if (pendingAdminAction.action === 'delete') {
              await removeManagedUser(pendingAdminAction.user.id)
              toast('User account permanently deleted.')
            } else {
              const blocked = pendingAdminAction.action === 'block'
              await setUserBlocked(pendingAdminAction.user.id, blocked)
              toast(blocked ? 'User account blocked.' : 'User account unblocked.')
            }
            setPendingAdminAction(null)
          } catch (error) {
            toast(error.message || 'The user account could not be updated.', 'warning')
          } finally {
            setManagingAccount(false)
          }
        }}
      />
    </div>
  )
}

export default UsersPage
