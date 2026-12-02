IF NOT EXISTS (SELECT 1 FROM dbo.departments WHERE name = N'Vận hành')
    INSERT INTO dbo.departments (id, name) VALUES ('dept_operations', N'Vận hành');

UPDATE u
SET department_id = d.id, version = u.version + 1, updated_at = SYSUTCDATETIME()
FROM dbo.users u
JOIN dbo.employee_types t ON t.id = u.employee_type_id
JOIN dbo.departments d ON d.name = N'Vận hành'
WHERE u.role = 'user' AND u.archived_at IS NULL AND t.name = N'Bán thời gian'
  AND (u.department_id IS NULL OR u.department_id <> d.id);
