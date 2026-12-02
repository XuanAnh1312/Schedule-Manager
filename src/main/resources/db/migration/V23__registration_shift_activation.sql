ALTER TABLE dbo.shifts ADD registration_pending BIT NOT NULL
    CONSTRAINT df_shifts_registration_pending DEFAULT (0) WITH VALUES;
GO

-- V21 created shifts as soon as registration opened. Move unused future slots
-- into the new queue while keeping edited shifts and any existing plans.
DECLARE @now DATETIME2(3) =
    CAST(SYSDATETIMEOFFSET() AT TIME ZONE 'SE Asia Standard Time' AS DATETIME2(3));

UPDATE s
SET registration_pending = 1
FROM dbo.shifts s
JOIN dbo.registration_timetable_cells c ON c.shift_id = s.id
JOIN dbo.periods p ON p.id = c.period_id
WHERE p.status IN ('open', 'locked')
  AND s.status = 'not_scheduled'
  AND s.version = 1
  AND s.cancelled_at IS NULL
  AND (s.shift_date > CAST(@now AS DATE)
    OR (s.shift_date = CAST(@now AS DATE) AND s.start_time > CAST(@now AS TIME)))
  AND NOT EXISTS (SELECT 1 FROM dbo.assignments a WHERE a.shift_id = s.id)
  AND NOT EXISTS (SELECT 1 FROM dbo.plan_assignments a WHERE a.shift_id = s.id)
  AND NOT EXISTS (
      SELECT 1
      FROM dbo.schedule_plans sp
      CROSS APPLY OPENJSON(sp.shift_ids_json) ids
      WHERE sp.period_id = c.period_id AND ids.[value] = s.id
  );
