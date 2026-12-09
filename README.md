# AV DYNAMICS · Meeting Management

An enterprise meeting management, CRM and productivity workspace built with React and Vite. Without Supabase configuration, accounts and records stay in this browser. With Supabase configured, accounts use Supabase Auth and workspace records sync to a private per-account database store.

---

## Features

**Authentication**
- Premium two-column login page with the AV DYNAMICS brand panel
- Inline email/password validation, password visibility toggle, loading and disabled button states
- Persistent Supabase Auth sessions, protected and public-only routes, logout
- LocalStorage/sessionStorage authentication when Supabase is not configured
- Supabase email-based password recovery with a dedicated reset page

**Dashboard**
- Three highlighted meeting cards — Today's (blue), Tomorrow's (green) and Upcoming (amber, after tomorrow) — computed live from the meetings store; each opens the Meetings list filtered to the same set
- Recent meetings and recent action items
- Recharts analytics: meetings by status, meeting activity over time, action item completion

**Companies & CRM**
- Table with search, industry filter, status filter, sortable columns, pagination
- Create / edit modals, delete confirmation
- Company details page: contact block, recent meetings, open action items, documents, activity timeline

**Meetings**
- List with search, department / company / status / date filters, sorting, pagination, bulk selection; columns for date & time, company, department, responsible, created by and status
- Create and edit forms: title, company (pick one or type a name that isn't listed), department, date, start time, status, type, responsible, created by (automatic), participants, agenda, notes, decisions, action items and remarks
- Meeting details with Meeting / Action Items / Documents tabs, agenda, notes, decisions, action items, remarks
- Add and remove participants, reschedule modal (sets status to Rescheduled), cancel, delete, save draft

**Action Items**
- Four-column Kanban (To Do, In Progress, Blocked, Done) with drag-and-drop **and** a status dropdown fallback
- Priorities (Low / Medium / High / Critical), assignment, due dates, meeting and company links, full CRUD

**Documents**
- Upload files to the private Supabase Storage bucket (or browser IndexedDB in local-only mode)
- Search, meeting / company / type filters, preview for images, PDFs and videos, Blob-based download, rename, delete
- Owners can manage documents; explicitly shared users and participants in the linked meeting can view and download them

**Teams & Users**
- Team CRUD, department assignment, team lead, members, team details with meetings and action items
- Role-based access for Admin, Editor, User and Guest; user directory, profile editing and account management follow the role permissions

**Notifications**
- Header notification center with unread count, mark as read, mark all as read
- Settings page: user notification settings, automation, other channels and nine system notification templates — every toggle persists

**Authentication settings**
- Login toggle, five authentication methods, sign-up mode (Disabled / Open / Domain Restricted with allowed domains), onboarding defaults, session timeout, two-factor, login attempt protection, password policy

**Profile**
- Avatar, contact details, team, department, last login, my-meeting and open-action counters
- Edit profile modal and a working change-password flow

**Global**
- ⌘K global search across meetings, companies, action items, documents, teams and users with grouped results and keyboard navigation
- Reusable modal, drawer, dropdown, table, pagination, toast and badge systems
- Skeleton loading, empty states, error states and an error boundary
- Responsive from 1440px down to 375px: sidebar becomes a drawer, tables scroll, Kanban scrolls horizontally, forms collapse to one column

---

## Technology

| Purpose | Choice |
| --- | --- |
| Framework | React 18 + Vite 5 (JavaScript, no TypeScript) |
| Routing | React Router DOM 6 |
| Styling | Tailwind CSS 3 with a custom AV DYNAMICS token set |
| Icons | Lucide React |
| Charts | Recharts |
| Persistence | LocalStorage cache with Supabase Auth and per-account database sync |

---

## Installation

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # production build into dist/
npm run preview  # serve the production build
```

The Supabase client reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from `.env`. Use real project values; the placeholder values in `.env.example` do not connect. For Vercel, add both variables under Project Settings → Environment Variables for each deployment environment, then redeploy. In Supabase Authentication → URL Configuration, set the deployed app as the Site URL and add both its origin and `/reset-password` URL to Redirect URLs. Email confirmation is disabled so signup does not send rate-limited confirmation emails; Supabase still validates addresses and prevents duplicate accounts.

Optional Supabase agent instructions:

```bash
npx skills add supabase/agent-skills
```

## Supabase database

The app stores credentials in Supabase Auth and saves workspace collections in `public.workspace_records`; passwords are never copied into workspace records. Auth profiles are maintained in `public.profiles`, and the `user_directory` view is available only to Admin, Editor and User accounts. The `20261208081335_role_based_access_control.sql` migration safely maps older role values to Admin, Editor, User or Guest, constrains new role values, and adds RLS checks for module, profile, account and record operations. The `20261208072906_guest_meeting_create_access.sql` migration allows Guests to create meetings and read meetings they own, are assigned to, or participate in, without granting update or delete access. Neither migration deletes existing accounts or workspace records.

Supabase signup is limited to User and Guest; Admin and Editor access is assigned by an Admin. The `manage-workspace-user` Edge Function checks the caller's current database role before user creation, profile updates, account deactivation and deletion. Only an Admin can change another user's email; email changes use Supabase Auth's current/new-address verification links, and the profile email changes through the Auth profile-sync trigger only after verification. Enable **Secure email change** in Supabase Auth and configure the `BREVO_API_KEY` and `BREVO_SENDER_EMAIL` Edge Function secrets for verification delivery. RLS independently blocks unauthorized direct database requests: Editors can manage users and edit profiles but cannot change roles, another user's email, deactivate accounts or delete users/records; User retains existing module permissions; Guest can create meetings and access meetings they own, are assigned to, or participate in. Guests still cannot edit or delete meetings or access other modules. At least one active Admin must remain. The local browser-only mode supports all four role views but is not a server-side security boundary.

```bash
supabase migration list --linked
supabase functions deploy manage-workspace-user
supabase functions deploy signup-role-options
```

The linked Supabase project has older role migrations and its migration history has local/remote gaps. Review `supabase migration list --linked`, back up the project, and reconcile pending migrations before applying the new RBAC migration; do not run a broad `db push` without resolving those gaps. Deploy the updated `manage-workspace-user` and `signup-role-options` Edge Functions after the database migration.
If meeting deletion reports that `public.delete_workspace_meeting(p_meeting_id)` is missing from the schema cache, apply `supabase/migrations/20261017082630_ensure_meeting_delete_rpc.sql` to the linked database and reload the PostgREST schema cache. This function runs as the caller and deletes only that caller's meeting records.

RLS must remain enabled; service-role credentials must never be exposed to the client. The RBAC migration layers role-based checks on the existing record ownership and meeting-participant policies. It also removes the former three-Admin cap while retaining the last-active-Admin safeguard. The migration and `supabase/tests/rbac_roles.test.sql` test are committed locally; they must be applied and run in the correct Supabase environment.
If users still see meetings they are not invited to, apply `supabase/migrations/20261017092940_restrict_meeting_visibility.sql` to the same Supabase project used by the deployed app. This forward migration removes any older permissive policies on meeting storage and recreates creator/participant-only policies. The Supabase client also filters meeting records by the current user's ID before displaying them; database RLS remains the security boundary for direct API access.

## Gmail meeting invitations

When a meeting is created with participants who have email addresses in the local user store, the app invokes the `send-meeting-invitations` Edge Function after a Supabase Auth session is available. The function sends one Gmail message to all recipients using Google OAuth refresh-token credentials. Configure Supabase Auth and these Edge Function secrets before using it:

```bash
supabase secrets set \
  GOOGLE_CLIENT_ID=... \
  GOOGLE_CLIENT_SECRET=... \
  GOOGLE_REFRESH_TOKEN=... \
  GOOGLE_SENDER_EMAIL=organizer@example.com
supabase functions deploy send-meeting-invitations
```

The Google OAuth client needs the Gmail API enabled and the `https://www.googleapis.com/auth/gmail.send` scope. The refresh token and client secret must remain server-side; never add them to `.env` variables prefixed with `VITE_`. The function source is in `supabase/functions/send-meeting-invitations/index.ts`.

## Accounts and roles
The only application roles are Admin, Editor, User and Guest. In Supabase mode, create a User or Guest account from signup; an Admin can then assign roles and manage accounts from Users. Admin and Editor can edit profiles; User can browse the directory without profile-management actions; Guest is limited to permitted meetings. In local browser-only mode, role checks are for product behavior only and do not protect server data.

---

## Architecture

```
UI (pages + components)
        │  calls
        ▼
services/*        ← all business logic and the only place that knows about storage
        │  calls
        ▼
      services/storageService.js   ← LocalStorage cache and remote persistence hook
```

- **No component touches `window.localStorage`.** Everything goes through `storageService`.
- Every write broadcasts a `avdynamics:store` CustomEvent. The `useStore` hook subscribes to it, so any screen reading a collection re-renders when another screen mutates it.
- No fixture records are seeded. Known legacy fixture IDs are removed from browser caches and the Supabase workspace-record collections without deleting registered Auth accounts or unrelated records.
- Configured Supabase mode loads the signed-in user's cloud records and syncs future changes; the browser cache is refreshed from the account on sign-in.
- Context providers: `ToastProvider` (global toasts) and `AuthProvider` (session, current user, login/logout).

### Project structure

```
src/
  assets/
  components/
    layout/      AppLayout, Sidebar, MobileSidebar, TopHeader, GlobalSearch
    common/      PageHeader, SearchBar, FilterBar, EmptyState, LoadingSkeleton,
                 ErrorState, ConfirmDialog, ErrorBoundary, Logo
    ui/          Button, Input, Textarea, Select, MultiSelect, Checkbox, Switch,
                 Modal, Drawer, Dropdown, Tabs, Badge, StatusBadge, PriorityBadge,
                 Card, Table, Pagination, Toast, Avatar, AvatarGroup
    dashboard/ companies/ meetings/ actionItems/ documents/ teams/ users/ notifications/
  pages/         Login, Dashboard, Companies, CompanyDetails, Meetings, CreateMeeting,
                 MeetingDetails, EditMeeting, ActionItems, Documents, Teams, TeamDetails,
                 Users, Notifications, Authentication, Profile, NotFound
  services/      storageService, authService, dashboardService, companiesService,
                 meetingsService, actionItemsService, documentsService, teamsService,
                 usersService, notificationsService
  hooks/         useStore, useLoading, useDebounce, usePagination
  context/       AuthContext, ToastContext
  data/          seedData.js, legacyDemoData.js
  utils/         format.js, validators.js
  routes/        AppRoutes.jsx, ProtectedRoute.jsx
```

### Routes

`/login` · `/dashboard` · `/companies` · `/companies/:id` · `/meetings` · `/meetings/create` · `/meetings/:id` · `/meetings/:id/edit` · `/action-items` · `/documents` · `/teams` · `/teams/:id` · `/users` · `/notifications` · `/authentication` · `/profile`

---

## LocalStorage structure

| Key | Shape |
| --- | --- |
| `avdynamics_auth` | `{ userId, name, email, role, remember, signedInAt }` |
| `avdynamics_users` | `[{ id, name, email, role, status, authMethod, teamId, department, phone, title, lastSeen, createdAt }]` (local demo mode may contain legacy passwords; remote sync strips them) |
| `avdynamics_companies` | `[{ id, name, industry, status, contactName, email, phone, website, location, notes, createdAt }]` |
| `avdynamics_teams` | `[{ id, name, department, leadId, memberIds[], status, description, createdAt }]` |
| `avdynamics_meetings` | `[{ id, ref, title, companyId, companyName, department, date, startTime, type, status, responsibleId, createdBy, agenda, notes, decisions, actionItemsText, remarks, participants[{ userId, type }], createdAt }] — `companyName` is only set when the company was typed in manually; older meetings may still carry `teamId`, `endTime`, `location`, `link`, `aiSummary`, `recordingUrl` (kept, no longer shown)` |
| `avdynamics_action_items` | `[{ id, title, description, status, priority, dueDate, assigneeId, meetingId, companyId, createdAt }]` |
| `avdynamics_documents` | `[{ id, name, type, size, meetingId, companyId, uploadedBy, fileKey?, dataUrl?, createdAt }]` (`fileKey` points to a private Supabase Storage object when configured, or browser IndexedDB in local-only mode; `dataUrl` is retained for older records) |
| `avdynamics_notifications` | `[{ id, type, title, message, link, read, createdAt }]` |
| `avdynamics_settings` | `{ notifications, automation, channels, templates[], auth, profile }` |
| `avdynamics_activity` | `[{ id, type, message, entityId, actorId, createdAt }]` |

When `remember me` is unchecked, the auth payload is written to `sessionStorage` under the same key instead.

---

## Future backend integration guide

The services layer was written as a drop-in seam. To move to a real API:

1. **Make the service functions async.** They already return plain values; change `getData(KEYS.meetings)` to `await http.get('/meetings')` inside `meetingsService` only. Component code changes from `const [meetings] = useStore(...)` to a data-fetching hook of your choice (React Query, SWR).
2. **Replace `storageService`.** Swap `read`/`write` for `fetch` calls and keep the same exported names (`getData`, `setData`, `addItem`, `updateItem`, `deleteItem`, `findItem`). The `avdynamics:store` broadcast can be replaced with cache invalidation.
3. **Replace `authService`.** `login` already returns `{ ok, session, user }` — point it at `POST /auth/login`, store the JWT where the session payload currently lives, and `AuthContext` keeps working unchanged.
4. **Documents.** Replace browser IndexedDB file storage with an upload endpoint returning a signed URL; `documentsService.isPreviewable` and the preview modal already work off a URL.
5. **Settings and notifications.** `getSettings` / `saveSection` map one-to-one onto `GET /settings` and `PATCH /settings/:section`.

No page or component imports storage directly, so steps 1–5 are the entire migration surface.
