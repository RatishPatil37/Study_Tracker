-- StudyOS V2 Migration: Partial Lecture Timestamps, Time Buckets, SmartSight Blocks & Safe Upserts
-- Non-destructive: uses standalone ALTER TABLE ... ADD COLUMN IF NOT EXISTS statements for full Supabase SQL Editor compatibility.

ALTER TABLE public.lectures ADD COLUMN IF NOT EXISTS runtime_seconds INTEGER;
ALTER TABLE public.lectures ADD COLUMN IF NOT EXISTS watched_seconds INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.lectures ADD COLUMN IF NOT EXISTS is_estimated BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.lectures ADD COLUMN IF NOT EXISTS deadline_local_date DATE;
ALTER TABLE public.lectures ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

ALTER TABLE public.playlists ADD COLUMN IF NOT EXISTS playback_speed NUMERIC(3, 2) NOT NULL DEFAULT 1.5;
ALTER TABLE public.playlists ADD COLUMN IF NOT EXISTS is_runtime_estimated BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.playlists ADD COLUMN IF NOT EXISTS deadline_local_date DATE;
ALTER TABLE public.playlists ADD COLUMN IF NOT EXISTS recorded_hours_note TEXT;

ALTER TABLE public.study_tasks ADD COLUMN IF NOT EXISTS video_total_seconds INTEGER;
ALTER TABLE public.study_tasks ADD COLUMN IF NOT EXISTS video_stopped_at_seconds INTEGER DEFAULT 0;
ALTER TABLE public.study_tasks ADD COLUMN IF NOT EXISTS time_bucket TEXT DEFAULT 'morning';
ALTER TABLE public.study_tasks ADD COLUMN IF NOT EXISTS is_blocked_commitment BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.study_tasks ADD COLUMN IF NOT EXISTS source_ref JSONB;

ALTER TABLE public.schedule_assignments ADD COLUMN IF NOT EXISTS time_bucket TEXT;

-- Ensure idempotent upsert keys match supabaseSync.ts
CREATE UNIQUE INDEX IF NOT EXISTS uq_study_tasks_user_title
    ON public.study_tasks(user_id, title);

CREATE UNIQUE INDEX IF NOT EXISTS uq_mock_tests_user_num_hist
    ON public.mock_tests(user_id, test_number, is_historical_baseline);

CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_user_date
    ON public.attendance_records(user_id, local_date);

-- Index due error reviews for fast Night Recall lookups
CREATE INDEX IF NOT EXISTS idx_error_items_user_next_review
    ON public.error_items(user_id, next_review_date)
    WHERE status <> 'mastered';
