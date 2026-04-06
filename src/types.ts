export type PayPeriod = {
  id: number;
  cycle: number;
  periodIndex: number;
  startDate: string;
  endDate: string;
};

export type JobType = {
  id: number;
  label: string;
  defaultHours: number;
};

export type RoLine = {
  id: number;
  roId: number;
  jobTypeId: number | null;
  description: string;
  hours: number;
  sortOrder: number;
};

export type RoSummary = {
  id: number;
  roNumber: string;
  workDate: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
  totalHours: number;
  vehicleModelId: number | null;
  vehicleCustom: string;
  vehicleDisplay: string;
  /** Tread depth numerators (displayed with /32). */
  treadDepth1: number | null;
  treadDepth2: number | null;
  treadDepth3: number | null;
  treadDepth4: number | null;
  brakeMm1: number | null;
  brakeMm2: number | null;
};

export type RoSearchHit = {
  id: number;
  roNumber: string;
  workDate: string;
  totalHours: number;
  payPeriodId: number | null;
  periodIndex: number | null;
};

export type RoDetail = RoSummary & {
  lines: RoLine[];
};

export type Totals = {
  dailyHours: number;
  periodHours: number;
  todayActualHours: number;
  periodActualHours: number;
  todayEfficiencyPct: number;
  periodEfficiencyPct: number;
};

export type JobCountRow = {
  jobTypeId: number | null;
  label: string;
  count: number;
};

export type ModelCountRow = {
  label: string;
  count: number;
};

export type MetricsDetail = {
  avgHoursPerRo: number;
  roCount: number;
  totalHours: number;
  totalLineCount: number;
  avgPaidLinesPerRo: number;
  actualHours: number;
  avgEfficiencyPct: number;
  jobCountsTop10: JobCountRow[];
  jobCountsAll: JobCountRow[];
  modelCounts: ModelCountRow[];
};

export type SettingsDto = {
  hourlyRate: number;
  advancedTracking: boolean;
};

export type StoryDto = {
  jobTypeId: number;
  cause: string;
  correction: string;
  opcode: string;
};

export type MetricsFilter = "today" | "period" | "ytd";

export type VehicleModel = {
  id: number;
  label: string;
  sortOrder: number;
};

export type WorkSessionDto = {
  id: number;
  clockIn: string;
  clockOut: string | null;
  workDate: string;
};

export type ClockStatus = {
  isOpen: boolean;
  openSince: string | null;
  isOnBreak: boolean;
  breakSince: string | null;
  sessionsToday: WorkSessionDto[];
};
