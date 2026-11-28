import { redirect } from "next/navigation";
import { SettingsClient } from "@/components/admin/settings-client";
import { getAdminSession } from "@/lib/security/auth";
import { getAppSettings, listProviderCredentialsAdmin } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  const session = await getAdminSession();
  if (!session) {
    redirect("/admin/login");
  }

  const [settings, providers] = await Promise.all([
    getAppSettings(),
    listProviderCredentialsAdmin(),
  ]);

  return (
    <SettingsClient
      adminEmail={session.email}
      initialSettings={settings}
      initialProviders={providers}
    />
  );
}
