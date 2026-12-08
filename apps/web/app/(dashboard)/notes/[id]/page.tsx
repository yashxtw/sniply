import React, { Suspense } from "react";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { NoteEditorClient } from "@/components/editor/NoteEditorClient";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function NoteDetailPage(context: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await context.params;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/sign-in?next=/notes/${id}`);
  }

  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <DashboardShell
        userEmail={user.email}
        userDisplayName={(user.user_metadata?.display_name as string | undefined) ?? null}
      >
        <NoteEditorClient noteId={id} />
      </DashboardShell>
    </Suspense>
  );
}
