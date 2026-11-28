export type AppType = "android" | "ios" | "desktop" | "web" | "cross_platform";
export type Pricing = "free" | "freemium" | "paid" | "unknown";
export type DownloadChannel =
  | "play_store"
  | "app_store"
  | "official_site"
  | "f_droid"
  | "github_releases"
  | "microsoft_store"
  | "web_app"
  | "third_party";

export interface SearchDownloadOption {
  label: string;
  url: string;
  channel: DownloadChannel;
  requiresSideload: boolean;
  verifiedAt?: string | Date | null;
}

export interface SearchResultApp {
  resultId: string;
  name: string;
  summary: string;
  differentiator: string;
  appType: AppType;
  pricing: Pricing;
  downloads: SearchDownloadOption[];
  sourceUrls: string[];
  hasSideloadLinks?: boolean;
}
