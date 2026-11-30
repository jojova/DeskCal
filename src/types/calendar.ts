export interface CalendarEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  startTime?: string; // HH:MM
  endTime?: string; // HH:MM
  allDay: boolean;
  color: string;
  location?: string;
  notes?: string;
}

export interface DeskCalSettings {
  leftMargin: number;
  rightMargin: number;
  topMargin: number;
  bottomMargin: number;
  panelOpacity: number; // 0.05 to 0.75
  firstDayOfWeek: 0 | 1; // 0 = Sunday, 1 = Monday
  respectTaskbar: boolean;
  textTheme: "light" | "dark";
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
