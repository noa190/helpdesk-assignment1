import { ApiError } from '../api.ts'

export const STATUSES = ['OPEN', 'RESOLVED', 'CLOSED'] as const
export const CATEGORIES = ['GENERAL_QUESTION', 'TECHNICAL_QUESTION', 'REFUND_REQUEST'] as const
export type TicketStatus = (typeof STATUSES)[number]
export type TicketCategory = (typeof CATEGORIES)[number]

export const statusLabel: Record<TicketStatus, string> = {
  OPEN: 'פתוחה',
  RESOLVED: 'טופלה',
  CLOSED: 'סגורה',
}

export const categoryLabel: Record<TicketCategory, string> = {
  GENERAL_QUESTION: 'שאלה כללית',
  TECHNICAL_QUESTION: 'שאלה טכנית',
  REFUND_REQUEST: 'בקשת החזר',
}

export const messageStatusLabel: Record<string, string> = {
  RECEIVED: 'התקבלה',
  QUEUED: 'ממתינה בתור לשליחה',
  SENT: 'נשלחה (אושרה ע״י הספק)',
  FAILED: 'השליחה נכשלה',
  UNKNOWN: 'תוצאת השליחה לא ידועה',
}

export const auditLabel: Record<string, string> = {
  TICKET_CREATED: 'הפנייה נפתחה',
  MESSAGE_RECEIVED: 'התקבלה הודעה מהלקוח',
  STATUS_CHANGED: 'המצב שונה',
  CATEGORY_CHANGED: 'הקטגוריה שונתה',
  DRAFT_CREATED: 'נוצרה טיוטת תשובה',
  REPLY_APPROVED: 'תשובה אושרה ונכנסה לתור',
  REPLY_SENT: 'התשובה נשלחה',
  REPLY_RETRY_SCHEDULED: 'ניסיון שליחה נכשל, ינוסה שוב',
  REPLY_FAILED: 'שליחת התשובה נכשלה',
  REPLY_UNKNOWN: 'תוצאת השליחה לא ידועה',
  REPLY_RETRY_REQUESTED: 'מנהל ביקש שליחה חוזרת',
}

/** Allowed status changes, as on the server. */
export const transitions: Record<TicketStatus, { to: TicketStatus; label: string }[]> = {
  OPEN: [{ to: 'RESOLVED', label: 'סימון כטופלה' }],
  RESOLVED: [
    { to: 'OPEN', label: 'פתיחה מחדש' },
    { to: 'CLOSED', label: 'סגירת הפנייה' },
  ],
  CLOSED: [],
}

const codeText: Record<string, string> = {
  network: 'אין חיבור לשרת. ודאו שהשרת פועל.',
  unauthenticated: 'פג תוקף ההתחברות. התחברו מחדש.',
  forbidden: 'אין לך הרשאה לפעולה הזו.',
  bad_origin: 'הבקשה נחסמה (מקור לא מורשה).',
  stale_version: 'מישהו אחר עדכן את הנתונים בינתיים. הנתונים נטענו מחדש; בדקו ונסו שוב.',
  ticket_closed: 'הפנייה סגורה ולא ניתן לשנות אותה.',
  invalid_transition: 'מעבר המצב הזה אינו מותר.',
  email_taken: 'כבר קיים משתמש עם כתובת הדוא״ל הזו.',
  cannot_delete_self: 'לא ניתן למחוק את החשבון שלך.',
  last_admin: 'לא ניתן למחוק את המנהל האחרון.',
  user_has_history: 'למשתמש יש היסטוריית טיפול בפניות שחייבת להישמר, ולכן לא ניתן למחוק אותו.',
  draft_already_approved: 'הטיוטה כבר אושרה.',
  idempotency_key_reused: 'האישור נשלח כבר עם תוכן אחר. רעננו ונסו שוב.',
  ai_invalid_output: 'ה-AI החזיר תשובה לא תקינה. אפשר להמשיך לטפל ידנית.',
  ai_timeout: 'ה-AI לא ענה בזמן. אפשר להמשיך לטפל ידנית.',
  ai_unavailable: 'ה-AI אינו זמין כרגע. אפשר להמשיך לטפל ידנית.',
  not_retryable: 'אפשר לשלוח שוב רק פריט שנכשל או שתוצאתו לא ידועה.',
}

/** A readable Hebrew message for any error. */
export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code && codeText[error.code]) return codeText[error.code] as string
    if (error.status === 400) return `קלט לא תקין: ${error.message}`
    return error.message
  }
  return error instanceof Error ? error.message : String(error)
}

export const formatDate = (value: string) =>
  new Date(value).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })
