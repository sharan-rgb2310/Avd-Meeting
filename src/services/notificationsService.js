import { KEYS, getData, setData, addItem, deleteItem } from './storageService'
import { defaultSettings } from '../data/seedData'
import { uid } from '../utils/format'

const LEGACY_NOTIFICATION_IDS = new Set(['ntf_1', 'ntf_2', 'ntf_3', 'ntf_4', 'ntf_5'])
const VALID_NOTIFICATION_TYPES = new Set(['meeting', 'action', 'mention', 'document', 'system'])

export const listNotifications = () => {
  const notifications = getData(KEYS.notifications, [])
  if (!Array.isArray(notifications)) return []

  const seen = new Set()
  return notifications.filter((notification) => {
    if (!notification || typeof notification !== 'object') return false

    const id = String(notification.id || '')
    if (!id || LEGACY_NOTIFICATION_IDS.has(id)) return false
    if (notification.type && !VALID_NOTIFICATION_TYPES.has(notification.type)) return false

    const title = String(notification.title || notification.message || '').trim()
    if (!title) return false

    if (notification.link) {
      const link = String(notification.link)
      if (!link.startsWith('/') || link.startsWith('//')) return false
    }

    const duplicateKey = notification.actionUpdateId
      ? `action-update:${notification.actionUpdateId}`
      : [
          notification.type || 'system',
          title,
          String(notification.body || notification.message || '').trim(),
          String(notification.link || '').trim(),
        ].join('|')
    if (seen.has(duplicateKey)) return false
    seen.add(duplicateKey)
    return true
  })
}

export const unreadCount = () => listNotifications().filter((n) => !n.read).length

export const pushNotification = (values) => {
  const existing = listNotifications()
  const duplicateKey = [
    values.type || 'system',
    String(values.title || '').trim(),
    String(values.body || values.message || '').trim(),
    String(values.link || '').trim(),
  ].join('|')
  const isDuplicate = existing.some((notification) => [
    notification.type || 'system',
    String(notification.title || '').trim(),
    String(notification.body || notification.message || '').trim(),
    String(notification.link || '').trim(),
  ].join('|') === duplicateKey)
  if (isDuplicate) return null

  return addItem(KEYS.notifications, {
    id: uid('ntf'),
    type: 'system',
    read: false,
    createdAt: new Date().toISOString(),
    ...values,
  })
}

export const markRead = (id) =>
  setData(KEYS.notifications, listNotifications().map((n) => (
    n.id === id ? { ...n, read: true, readAt: new Date().toISOString() } : n
  )))

export const markAllRead = () =>
  setData(KEYS.notifications, listNotifications().map((n) => ({
    ...n,
    read: true,
    readAt: n.readAt || new Date().toISOString(),
  })))

export const removeNotification = (id) => deleteItem(KEYS.notifications, id)

export const getSettings = () => {
  const stored = getData(KEYS.settings, null)
  if (!stored) return defaultSettings
  return {
    ...defaultSettings,
    ...stored,
    notifications: { ...defaultSettings.notifications, ...stored.notifications },
    automation: { ...defaultSettings.automation, ...stored.automation },
    channels: { ...defaultSettings.channels, ...stored.channels },
    auth: { ...defaultSettings.auth, ...stored.auth, methods: { ...defaultSettings.auth.methods, ...stored.auth?.methods } },
    templates: stored.templates || defaultSettings.templates,
  }
}

export const saveSettings = (patch) => {
  const next = { ...getSettings(), ...patch }
  setData(KEYS.settings, next)
  return next
}

export const saveSection = (section, patch) => {
  const current = getSettings()
  return saveSettings({ [section]: { ...current[section], ...patch } })
}
