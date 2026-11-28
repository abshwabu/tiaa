import { SearchWorkspace } from "@/components/search/search-workspace";
import { getAppSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  let defaultIncludeWebApps = false;
  try {
    const settings = await getAppSettings();
    defaultIncludeWebApps = settings.defaultIncludeWebApps;
  } catch {
    defaultIncludeWebApps = false;
  }

  return <SearchWorkspace initialIncludeWebApps={defaultIncludeWebApps} variant="home" />;
}
