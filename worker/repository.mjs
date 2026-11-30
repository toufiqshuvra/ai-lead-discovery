export function createRepository(supabase) {
  return {
    async enqueueDueSchedules(limit) {
      const { data, error } = await supabase.rpc("enqueue_due_schedules", { p_limit: limit });
      if (error) throw new Error(`Unable to enqueue due schedules: ${error.message}`);
      return data ?? 0;
    },
    async claimJobs(limit) {
      const { data, error } = await supabase.rpc("claim_research_jobs", { p_limit: limit });
      if (error) throw new Error(`Unable to claim research jobs: ${error.message}`);
      return data ?? [];
    },
    async getSource(id) {
      const { data, error } = await supabase.from("sources")
        .select("id,site,operation,arguments,enabled,archived_at,provider")
        .eq("id", id)
        .single();
      if (error) return null;
      return data;
    },
    async getCategories(workspaceId) {
      const { data, error } = await supabase.from("categories")
        .select("id,name,description,keywords").eq("workspace_id", workspaceId).eq("active", true);
      if (error) throw new Error(`Unable to load workspace taxonomy: ${error.message}`);
      return data ?? [];
    },
    async getWorkspaceSettings(workspaceId) {
      const { data, error } = await supabase.from("workspaces")
        .select("ai_classification_criteria,archived_at")
        .eq("id", workspaceId)
        .maybeSingle();
      if (error) throw new Error(`Unable to load workspace classification settings: ${error.message}`);
      return data;
    },
    async isWorkspaceActive(workspaceId) {
      const { data, error } = await supabase.from("workspaces")
        .select("id")
        .eq("id", workspaceId)
        .is("archived_at", null)
        .maybeSingle();
      if (error) throw new Error(`Unable to verify workspace status: ${error.message}`);
      return Boolean(data);
    },
    async upsertOpportunities(rows) {
      const { data, error } = await supabase.from("opportunities").upsert(rows, {
        onConflict: "workspace_id,source_id,external_id",
        ignoreDuplicates: true,
      }).select("id");
      if (error) throw new Error(`Unable to save opportunities: ${error.message}`);
      return data?.length ?? 0;
    },
    async saveResearchOpportunity(row, dedupeKey) {
      const { data, error } = await supabase.rpc("save_research_opportunity", {
        p_opportunity: row,
        p_dedupe_key: dedupeKey,
      });
      if (error) throw new Error(`Unable to save research opportunity: ${error.message}`);
      return data === true;
    },
    async finishJob(id, values) {
      const { error } = await supabase.from("research_jobs").update({
        ...values,
        finished_at: new Date().toISOString(),
      }).eq("id", id).eq("status", "running");
      if (error) throw new Error(`Unable to record job result: ${error.message}`);
    },
  };
}
