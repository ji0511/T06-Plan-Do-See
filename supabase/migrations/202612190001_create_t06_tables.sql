
-- =====================================================
-- T06 Plan-Do-See Diary
-- Migration: 202612190001
-- Existing T04 tables are not modified.
-- =====================================================

-- 1. Plans
CREATE TABLE public.t06_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    priority TEXT NOT NULL
        CHECK (priority IN ('low', 'medium', 'high')),
    success_criteria TEXT NOT NULL,
    expected_minutes INTEGER NOT NULL
        CHECK (expected_minutes > 0),
    improvement TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (end_date >= start_date)
);

-- 2. Plan revision history
CREATE TABLE public.t06_plan_revisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_id UUID NOT NULL
        REFERENCES public.t06_plans(id) ON DELETE RESTRICT,
    previous_data JSONB NOT NULL,
    revised_data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Tasks
CREATE TABLE public.t06_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_id UUID NOT NULL
        REFERENCES public.t06_plans(id) ON DELETE RESTRICT,
    title TEXT NOT NULL,
    due_date DATE,
    priority TEXT NOT NULL
        CHECK (priority IN ('low', 'medium', 'high')),
    tags TEXT[] NOT NULL DEFAULT '{}',
    expected_minutes INTEGER NOT NULL
        CHECK (expected_minutes > 0),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'in_progress', 'completed')),
    deleted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Execution records
-- Actual minutes are calculated from timestamps.
-- Execution records are retained even if a task is deleted.
CREATE TABLE public.t06_execution_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id UUID NOT NULL
        REFERENCES public.t06_tasks(id) ON DELETE RESTRICT,
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ,
    actual_minutes INTEGER GENERATED ALWAYS AS (
        CASE
            WHEN ended_at IS NULL THEN NULL
            ELSE GREATEST(
                0,
                FLOOR(EXTRACT(EPOCH FROM (ended_at - started_at)) / 60)::INTEGER
            )
        END
    ) STORED,
    blockage_reason TEXT,
    completion_key UUID UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (ended_at IS NULL OR ended_at >= started_at)
);

-- 5. Reflections
CREATE TABLE public.t06_reflections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_id UUID NOT NULL
        REFERENCES public.t06_plans(id) ON DELETE RESTRICT,
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    improvement TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (period_end >= period_start)
);

-- 6. Automatically preserve plan revisions
CREATE OR REPLACE FUNCTION public.t06_save_plan_revision()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = now();

    INSERT INTO public.t06_plan_revisions (
        plan_id,
        previous_data,
        revised_data
    )
    VALUES (
        OLD.id,
        to_jsonb(OLD),
        to_jsonb(NEW)
    );

    RETURN NEW;
END;
$$;

CREATE TRIGGER t06_plan_revision_trigger
BEFORE UPDATE ON public.t06_plans
FOR EACH ROW
EXECUTE FUNCTION public.t06_save_plan_revision();

-- 7. Automatically update task timestamp
CREATE OR REPLACE FUNCTION public.t06_update_task_timestamp()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

CREATE TRIGGER t06_task_updated_at_trigger
BEFORE UPDATE ON public.t06_tasks
FOR EACH ROW
EXECUTE FUNCTION public.t06_update_task_timestamp();

-- 8. Indexes
CREATE INDEX idx_t06_tasks_plan_id
ON public.t06_tasks(plan_id);

CREATE INDEX idx_t06_tasks_due_date
ON public.t06_tasks(due_date);

CREATE INDEX idx_t06_tasks_status
ON public.t06_tasks(status);

CREATE INDEX idx_t06_tasks_active
ON public.t06_tasks(plan_id)
WHERE deleted_at IS NULL;

CREATE INDEX idx_t06_revisions_plan_id
ON public.t06_plan_revisions(plan_id);

CREATE INDEX idx_t06_execution_task_id
ON public.t06_execution_records(task_id);

CREATE INDEX idx_t06_execution_started_at
ON public.t06_execution_records(started_at);

CREATE INDEX idx_t06_reflections_plan_id
ON public.t06_reflections(plan_id);

-- 9. Reflection aggregation view
CREATE VIEW public.t06_reflection_summary
WITH (security_invoker = true)
AS
SELECT
    p.id AS plan_id,
    p.title AS plan_title,
    COUNT(DISTINCT t.id) FILTER (
        WHERE t.deleted_at IS NULL
    ) AS planned_count,
    COUNT(DISTINCT t.id) FILTER (
        WHERE t.deleted_at IS NULL
          AND t.status = 'completed'
    ) AS completed_count,
    COUNT(DISTINCT t.id) FILTER (
        WHERE t.deleted_at IS NULL
          AND t.status <> 'completed'
          AND t.due_date < CURRENT_DATE
    ) AS delayed_count,
    COUNT(DISTINCT t.id) FILTER (
        WHERE t.deleted_at IS NULL
          AND EXISTS (
              SELECT 1
              FROM public.t06_execution_records er
              WHERE er.task_id = t.id
                AND er.blockage_reason IS NOT NULL
                AND btrim(er.blockage_reason) <> ''
          )
    ) AS blocked_count,
    COALESCE(SUM(t.expected_minutes) FILTER (
        WHERE t.deleted_at IS NULL
    ), 0) AS expected_minutes,
    COALESCE(SUM((
        SELECT COALESCE(SUM(er.actual_minutes), 0)
        FROM public.t06_execution_records er
        WHERE er.task_id = t.id
    )) FILTER (
        WHERE t.deleted_at IS NULL
    ), 0) AS actual_minutes
FROM public.t06_plans p
LEFT JOIN public.t06_tasks t ON t.plan_id = p.id
GROUP BY p.id, p.title;

-- 10. Evidence view for navigating from summary to source records
CREATE VIEW public.t06_reflection_evidence
WITH (security_invoker = true)
AS
SELECT
    t.plan_id,
    t.id AS task_id,
    t.title AS task_title,
    t.status,
    t.due_date,
    t.expected_minutes,
    er.id AS execution_record_id,
    er.started_at,
    er.ended_at,
    er.actual_minutes,
    er.blockage_reason
FROM public.t06_tasks t
LEFT JOIN public.t06_execution_records er
    ON er.task_id = t.id
WHERE t.deleted_at IS NULL;

-- 11. Enable RLS
ALTER TABLE public.t06_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.t06_plan_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.t06_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.t06_execution_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.t06_reflections ENABLE ROW LEVEL SECURITY;

-- 12. Anonymous access for this login-free assignment
GRANT SELECT, INSERT, UPDATE, DELETE
ON public.t06_plans,
   public.t06_plan_revisions,
   public.t06_tasks,
   public.t06_execution_records,
   public.t06_reflections
TO anon;

GRANT SELECT
ON public.t06_reflection_summary,
   public.t06_reflection_evidence
TO anon;

CREATE POLICY t06_plans_anon_all
ON public.t06_plans
FOR ALL TO anon
USING (true)
WITH CHECK (true);

CREATE POLICY t06_revisions_anon_all
ON public.t06_plan_revisions
FOR ALL TO anon
USING (true)
WITH CHECK (true);

CREATE POLICY t06_tasks_anon_all
ON public.t06_tasks
FOR ALL TO anon
USING (true)
WITH CHECK (true);

CREATE POLICY t06_execution_anon_all
ON public.t06_execution_records
FOR ALL TO anon
USING (true)
WITH CHECK (true);

CREATE POLICY t06_reflections_anon_all
ON public.t06_reflections
FOR ALL TO anon
USING (true)
WITH CHECK (true);
