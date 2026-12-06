import type {
  AiMentionSource,
  ConnectorType,
  EmploymentType,
  ExperienceLevel,
  RoleCategory,
  SalaryPeriod,
  WorkMode,
} from "../../db/schema";

export type {
  AiMentionSource,
  ConnectorType,
  EmploymentType,
  ExperienceLevel,
  RoleCategory,
  SalaryPeriod,
  WorkMode,
};

export interface SourceRecord {
  id: string;
  name: string;
  connectorType: ConnectorType;
  priorityTier: number;
  config: Record<string, unknown>;
  isActive?: boolean;
}

export interface RawJobListing {
  externalId?: string;
  title: string;
  companyName: string;
  companyWebsite?: string | null;
  companyLogoUrl?: string | null;
  applyUrl: string;
  locationRaw?: string | null;
  workModeHint?: WorkMode;
  employmentTypeHint?: EmploymentType;
  salaryMinHint?: number | null;
  salaryMaxHint?: number | null;
  salaryCurrencyHint?: string | null;
  salaryPeriodHint?: SalaryPeriod | null;
  descriptionText: string;
  postedAt?: Date | null;
  tags?: string[];
  rawPayload?: unknown;
}

export interface ExtractedJobData {
  isRelevantCreativeRole: boolean;
  roleCategory: RoleCategory;
  employmentType: EmploymentType;
  workMode: WorkMode;
  locationRaw: string | null;
  regionTags: string[];
  experienceLevel: ExperienceLevel;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: SalaryPeriod | null;
  companyName: string;
  companyWebsite: string | null;
  aiTools: string[];
  aiMentionSource: AiMentionSource;
  requirements: string[];
  summary: string;
  relevanceScore: number;
}

export interface SourceConnector {
  readonly type: ConnectorType;
  fetchListings(source: SourceRecord): Promise<RawJobListing[]>;
}
