import React, { Suspense } from "react";
import { redirect } from "next/navigation";
import { DashboardClient } from "@/components/dashboard/DashboardClient";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/sign-in?next=/dashboard");
  }

  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <DashboardShell
        userEmail={user.email}
        userDisplayName={(user.user_metadata?.display_name as string | undefined) ?? null}
      >
        <DashboardClient />
      </DashboardShell>
    </Suspense>
  );
}
