export { sendReportEmail, type ReportEmailParams, type SendEmailOutcome } from "./email";
export {
  handleCreateReportPost,
  handleLeadCapturePost,
  type ReportHandlerDeps,
} from "./handlers";
export {
  checkLeadRateLimit,
  LEAD_IP_LIMIT_PER_MIN,
  resetLocalLeadRateLimitForTests,
} from "./rate-limit";
export {
  CreateReportRequestSchema,
  LeadCaptureRequestSchema,
  PublicReportSchema,
  SpendBandSchema,
  type CreateReportRequest,
  type LeadCaptureRequest,
  type LeadRecord,
  type PublicReport,
  type SpendBand,
} from "./schemas";
export {
  createReportsRepository,
  getLocalLeadsForTests,
  resetLocalReportsStoreForTests,
  type ReportsRepository,
} from "./store";
