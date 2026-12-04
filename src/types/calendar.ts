export interface CalendarEvent {
  id: string;
  calendarId: string;
  title: string;
  date: string; // YYYY-MM-DD
  endDate?: string | null;
  startTime?: string | null; // HH:MM
  endTime?: string | null; // HH:MM
  allDay: boolean;
  color: string;
  location?: string | null;
  notes?: string | null;
}

export interface EventInput {
  calendarId: string;
  title: string;
  date: string;
  startTime?: string;
  endTime?: string;
  allDay: boolean;
  location?: string;
  notes?: string;
  color?: string;
}

export interface AccountInfo {
  id: string;
  email: string;
  name?: string | null;
  picture?: string | null;
}

export interface CalendarInfo {
  id: string;
  accountId: string;
  summary: string;
  backgroundColor: string;
  primaryCal: boolean;
  selected: boolean;
}

export interface TaskListInfo {
  id: string;
  accountId: string;
  title: string;
  selected: boolean;
}

export interface TaskItem {
  id: string;
  taskListId: string;
  title: string;
  notes?: string | null;
  dueDate?: string | null;
  completed: boolean;
  updatedAt?: string | null;
}

export interface TaskInput {
  taskListId: string;
  title: string;
  notes?: string;
  dueDate?: string;
}

export interface AuthStatus {
  signedIn: boolean;
  hasClientId: boolean;
  hasBuiltInOAuth: boolean;
  clientId?: string | null;
  accounts: AccountInfo[];
}

export interface SyncSummary {
  syncedCalendars: number;
  updatedEvents: number;
  deletedEvents: number;
  lastSyncAt: string;
}

export type CalendarView = "day" | "week" | "month" | "tasks";

export interface DeskCalSettings {
  leftMargin: number;
  rightMargin: number;
  topMargin: number;
  bottomMargin: number;
  panelOpacity: number; // 0.05 to 0.75
  firstDayOfWeek: 0 | 1; // 0 = Sunday, 1 = Monday
  respectTaskbar: boolean;
  textTheme: "light" | "dark";
  viewMode: CalendarView;
  hourHeight: number;
}

export interface WallpaperStatus {
  attached: boolean;
  editMode: boolean;
  fallbackMode: boolean;
  activeMonitor: number;
  message?: string | null;
}

export interface MonitorInfo {
  index: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  workX: number;
  workY: number;
  workWidth: number;
  workHeight: number;
  isPrimary: boolean;
}
