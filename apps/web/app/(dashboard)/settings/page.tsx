import React, { Suspense } from "react";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { SettingsClient } from "@/components/settings/SettingsClient";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/sign-in?next=/settings");
  }

  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <DashboardShell
        userEmail={user.email}
        userDisplayName={(user.user_metadata?.display_name as string | undefined) ?? null}
      >
        <SettingsClient userEmail={user.email ?? null} userId={user.id} />
      </DashboardShell>
    </Suspense>
  );
}
