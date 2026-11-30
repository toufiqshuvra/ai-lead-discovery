-- Signal Desk V1.1
-- Source editing, safe archiving and lead note management

-- 1. Support source archiving
ALTER TABLE public.sources
ADD COLUMN IF NOT EXISTS archived_at timestamptz;

-- An archived source must remain disabled
ALTER TABLE public.sources
ADD CONSTRAINT sources_archived_must_be_disabled
CHECK (archived_at IS NULL OR enabled = false);

-- 2. Allow updates to source configuration
GRANT UPDATE (
    name,
    site,
    operation,
    arguments,
    terms_url,
    enabled,
    archived_at
)
ON TABLE public.sources
TO authenticated;

-- 3. Add note modification timestamp
ALTER TABLE public.lead_notes
ADD COLUMN IF NOT EXISTS updated_at timestamptz;

-- 4. Automatically update note modification time
CREATE OR REPLACE FUNCTION public.touch_lead_note()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

CREATE TRIGGER lead_notes_touch_updated_at
BEFORE UPDATE ON public.lead_notes
FOR EACH ROW
EXECUTE FUNCTION public.touch_lead_note();

-- 5. Grant limited note management permissions
GRANT UPDATE (body)
ON TABLE public.lead_notes
TO authenticated;

GRANT DELETE
ON TABLE public.lead_notes
TO authenticated;

-- 6. Authors can edit their own notes.
-- Workspace admins can manage notes in their workspace.
CREATE POLICY "authors and admins update lead notes"
ON public.lead_notes
FOR UPDATE
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.workspace_members wm
        WHERE wm.workspace_id = lead_notes.workspace_id
          AND wm.user_id = auth.uid()
          AND (
              lead_notes.author_id = auth.uid()
              OR wm.role::text = 'admin'
          )
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.workspace_members wm
        WHERE wm.workspace_id = lead_notes.workspace_id
          AND wm.user_id = auth.uid()
          AND (
              lead_notes.author_id = auth.uid()
              OR wm.role::text = 'admin'
          )
    )
);

-- 7. Authors and workspace admins can delete notes
CREATE POLICY "authors and admins delete lead notes"
ON public.lead_notes
FOR DELETE
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.workspace_members wm
        WHERE wm.workspace_id = lead_notes.workspace_id
          AND wm.user_id = auth.uid()
          AND (
              lead_notes.author_id = auth.uid()
              OR wm.role::text = 'admin'
          )
    )
);

-- 8. Optimize active source listing
CREATE INDEX IF NOT EXISTS sources_active_workspace_idx
ON public.sources (workspace_id, created_at DESC)
WHERE archived_at IS NULL;