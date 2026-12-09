import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import PageHeader from '../components/common/PageHeader'
import MeetingForm, { emptyMeeting } from '../components/meetings/MeetingForm'
import LoadingSkeleton from '../components/common/LoadingSkeleton'
import { KEYS, getData } from '../services/storageService'
import { createMeeting, updateMeeting } from '../services/meetingsService'
import { persistFormSubmission } from '../services/formDraftService'
import { pushNotification } from '../services/notificationsService'
import useStore from '../hooks/useStore'
import useLoading from '../hooks/useLoading'
import { useToast } from '../context/ToastContext'
import { useAuth } from '../context/AuthContext'
import { formatDate, formatTime } from '../utils/format'
import { fetchGuestMeetingInvitees } from '../services/supabaseSharedWorkspaceService'
import { normalizeRole } from '../utils/accessControl'

export const toParticipants = (ids, organizerId) =>
  ids.map((id, i) => ({ userId: id, type: id === organizerId || (!organizerId && i === 0) ? 'Organizer' : 'Team Member' }))

const CreateMeeting = () => {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { user } = useAuth()
  const loading = useLoading(300)
  const [params] = useSearchParams()

  const [companies] = useStore(() => getData(KEYS.companies, []))
  const [teams] = useStore(() => getData(KEYS.teams, []))
  const [users] = useStore(() => getData(KEYS.users, []))
  const [guestInvitees, setGuestInvitees] = useState([])

  useEffect(() => {
    if (normalizeRole(user?.role) !== 'Guest') return undefined

    let active = true
    fetchGuestMeetingInvitees()
      .then((invitees) => {
        if (active) setGuestInvitees(invitees)
      })
      .catch((error) => {
        console.warn('Guest meeting invitees could not be loaded:', error.message)
        window.dispatchEvent(new CustomEvent('avdynamics:sync-error', { detail: { message: error.message } }))
      })

    return () => {
      active = false
    }
  }, [user?.id, user?.role])

  const participantUsers = useMemo(() => {
    if (normalizeRole(user?.role) !== 'Guest') return users

    const eligibleUsers = [...users, ...guestInvitees]
      .filter((person) => ['Admin', 'Editor', 'Guest'].includes(normalizeRole(person.role)))
    return [...new Map(eligibleUsers.map((person) => [String(person.id), person])).values()]
      .sort((left, right) => left.name.localeCompare(right.name))
  }, [guestInvitees, user?.role, users])

  const initial = useMemo(() => {
    const teamId = params.get('teamId') || ''
    const team = teams.find((t) => t.id === teamId)
    return {
      ...emptyMeeting(),
      companyId: params.get('companyId') || '',
      // Opened from a team page: keep the team link and pre-fill its department.
      ...(team ? { teamId: team.id, department: team.department || '' } : {}),
      createdBy: user?.id || '',
      participantIds: user ? [user.id] : [],
    }
  }, [params, user, teams])

  if (loading) return <LoadingSkeleton rows={8} />

  return (
    <div className="space-y-5">
      <PageHeader back title="Create meeting" description="Schedule a meeting and invite the people who need to be there." />
      <MeetingForm
        title="Meeting details"
        description="Everything here can be changed later from the meeting page."
        initialValues={initial}
        userId={user?.id}
        draftScope="create"
        companies={companies}
        teams={teams}
        users={users}
        participantUsers={participantUsers}
        submitLabel="Create meeting"
        onSubmit={async (values, draftId) => {
          const previousMeetings = getData(KEYS.meetings, [])
          const { participantIds, ...rest } = values
          delete rest.createdBy
          delete rest.manualCompany
          const existing = previousMeetings.find((meeting) => meeting.id === draftId)
          const meeting = existing
            ? updateMeeting(draftId, {
                ...rest,
                participants: toParticipants(participantIds, user?.id),
              }, user?.name)
            : createMeeting(
                {
                  ...rest,
                  id: draftId,
                  createdBy: user?.id,
                  participants: toParticipants(participantIds, user?.id),
                },
                user?.name
              )
          await persistFormSubmission(KEYS.meetings, previousMeetings)
          if (!existing) {
            pushNotification({
              type: 'meeting',
              title: `${meeting.title} was scheduled`,
              body: `${formatDate(meeting.date)} at ${formatTime(meeting.startTime)}.`,
              link: `/meetings/${meeting.id}`,
            })
          }
          toast('Meeting created successfully.')
          return meeting
        }}
        onSuccess={(meeting) => navigate(`/meetings/${meeting.id}`)}
        onSaveDraft={() => {
          toast('Draft saved. You can continue it when you return to create a meeting.', 'info')
          navigate('/meetings')
        }}
      />
    </div>
  )
}

export default CreateMeeting
