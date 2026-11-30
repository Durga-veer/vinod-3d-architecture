-- 1. Extend public.client_projects
ALTER TABLE public.client_projects
  ADD COLUMN quote_id uuid NULL REFERENCES public.quotes(id) ON DELETE SET NULL,
  ADD COLUMN contract_value numeric(14,2) NULL CHECK (contract_value >= 0),
  ADD COLUMN start_date date NULL,
  ADD COLUMN target_handover date NULL;

CREATE INDEX client_projects_quote_id_idx ON public.client_projects (quote_id);

-- 2. public.project_milestones
CREATE TABLE public.project_milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.client_projects(id) ON DELETE CASCADE,
  stage text NOT NULL CHECK (stage IN ('Site marking','Foundation','Brickwork','Structure','Finishing','Landscaping','Handover')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  planned_date date NULL,
  completed_on date NULL,
  notes text NULL CHECK (notes IS NULL OR char_length(notes) <= 500),
  sort_order integer NOT NULL DEFAULT 0,
  UNIQUE (project_id, stage)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_milestones TO authenticated;
GRANT ALL ON public.project_milestones TO service_role;

ALTER TABLE public.project_milestones ENABLE ROW LEVEL SECURITY;

CREATE INDEX project_milestones_project_sort_idx ON public.project_milestones (project_id, sort_order);

CREATE POLICY "Clients and admins can view project milestones"
ON public.project_milestones FOR SELECT TO authenticated
USING (
  (SELECT public.has_role((SELECT auth.uid()), 'admin'))
  OR project_id IN (SELECT id FROM public.client_projects WHERE client_user_id = (SELECT auth.uid()))
);

CREATE POLICY "Admins can insert project milestones"
ON public.project_milestones FOR INSERT TO authenticated
WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can update project milestones"
ON public.project_milestones FOR UPDATE TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')))
WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can delete project milestones"
ON public.project_milestones FOR DELETE TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

-- 3. public.project_updates
CREATE TABLE public.project_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.client_projects(id) ON DELETE CASCADE,
  author_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  stage text NULL CHECK (stage IS NULL OR stage IN ('Site marking','Foundation','Brickwork','Structure','Finishing','Landscaping','Handover')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  visible_to_client boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_updates TO authenticated;
GRANT ALL ON public.project_updates TO service_role;

ALTER TABLE public.project_updates ENABLE ROW LEVEL SECURITY;

CREATE INDEX project_updates_project_created_idx ON public.project_updates (project_id, created_at DESC);
CREATE INDEX project_updates_author_id_idx ON public.project_updates (author_id);

CREATE POLICY "Clients and admins can view project updates"
ON public.project_updates FOR SELECT TO authenticated
USING (
  (SELECT public.has_role((SELECT auth.uid()), 'admin'))
  OR (
    visible_to_client = true
    AND project_id IN (SELECT id FROM public.client_projects WHERE client_user_id = (SELECT auth.uid()))
  )
);

CREATE POLICY "Admins can insert project updates"
ON public.project_updates FOR INSERT TO authenticated
WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can update project updates"
ON public.project_updates FOR UPDATE TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')))
WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can delete project updates"
ON public.project_updates FOR DELETE TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

-- 4. public.project_photos
CREATE TABLE public.project_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.client_projects(id) ON DELETE CASCADE,
  update_id uuid NULL REFERENCES public.project_updates(id) ON DELETE CASCADE,
  storage_path text NOT NULL UNIQUE CHECK (char_length(storage_path) BETWEEN 1 AND 300),
  caption text NULL CHECK (caption IS NULL OR char_length(caption) <= 200),
  visible_to_client boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_photos TO authenticated;
GRANT ALL ON public.project_photos TO service_role;

ALTER TABLE public.project_photos ENABLE ROW LEVEL SECURITY;

CREATE INDEX project_photos_project_created_idx ON public.project_photos (project_id, created_at DESC);
CREATE INDEX project_photos_update_id_idx ON public.project_photos (update_id);

CREATE POLICY "Clients and admins can view project photos"
ON public.project_photos FOR SELECT TO authenticated
USING (
  (SELECT public.has_role((SELECT auth.uid()), 'admin'))
  OR (
    visible_to_client = true
    AND project_id IN (SELECT id FROM public.client_projects WHERE client_user_id = (SELECT auth.uid()))
  )
);

CREATE POLICY "Admins can insert project photos"
ON public.project_photos FOR INSERT TO authenticated
WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can update project photos"
ON public.project_photos FOR UPDATE TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')))
WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can delete project photos"
ON public.project_photos FOR DELETE TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

-- 5. public.project_payments
CREATE TABLE public.project_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.client_projects(id) ON DELETE CASCADE,
  stage text NULL CHECK (stage IS NULL OR stage IN ('Site marking','Foundation','Brickwork','Structure','Finishing','Landscaping','Handover')),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  due_date date NULL,
  paid_on date NULL,
  payment_ref text NULL CHECK (payment_ref IS NULL OR char_length(payment_ref) <= 80),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_payments TO authenticated;
GRANT ALL ON public.project_payments TO service_role;

ALTER TABLE public.project_payments ENABLE ROW LEVEL SECURITY;

CREATE INDEX project_payments_project_sort_idx ON public.project_payments (project_id, sort_order);

CREATE POLICY "Clients and admins can view project payments"
ON public.project_payments FOR SELECT TO authenticated
USING (
  (SELECT public.has_role((SELECT auth.uid()), 'admin'))
  OR project_id IN (SELECT id FROM public.client_projects WHERE client_user_id = (SELECT auth.uid()))
);

CREATE POLICY "Admins can insert project payments"
ON public.project_payments FOR INSERT TO authenticated
WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can update project payments"
ON public.project_payments FOR UPDATE TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')))
WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE POLICY "Admins can delete project payments"
ON public.project_payments FOR DELETE TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

-- 6. Storage RLS policies for private 'project-media' bucket
CREATE POLICY "Clients and admins can view project media"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'project-media'
  AND (
    (SELECT public.has_role((SELECT auth.uid()), 'admin'))
    OR EXISTS (
      SELECT 1
      FROM public.project_photos pp
      JOIN public.client_projects cp ON cp.id = pp.project_id
      WHERE pp.storage_path = storage.objects.name
        AND pp.visible_to_client = true
        AND cp.client_user_id = (SELECT auth.uid())
    )
  )
);

CREATE POLICY "Admins can insert project media"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'project-media'
  AND (SELECT public.has_role((SELECT auth.uid()), 'admin'))
);

CREATE POLICY "Admins can update project media"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'project-media'
  AND (SELECT public.has_role((SELECT auth.uid()), 'admin'))
)
WITH CHECK (
  bucket_id = 'project-media'
  AND (SELECT public.has_role((SELECT auth.uid()), 'admin'))
);

CREATE POLICY "Admins can delete project media"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'project-media'
  AND (SELECT public.has_role((SELECT auth.uid()), 'admin'))
);