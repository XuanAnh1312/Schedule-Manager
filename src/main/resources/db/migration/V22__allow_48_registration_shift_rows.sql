DECLARE @old_check SYSNAME;
SELECT @old_check = c.name
FROM sys.check_constraints c
WHERE c.parent_object_id = OBJECT_ID(N'dbo.registration_timetable_cells')
  AND c.parent_column_id = COLUMNPROPERTY(c.parent_object_id, N'row_index', 'ColumnId');

IF @old_check IS NOT NULL
BEGIN
    DECLARE @drop_check NVARCHAR(300) =
        N'ALTER TABLE dbo.registration_timetable_cells DROP CONSTRAINT ' + QUOTENAME(@old_check);
    EXEC sp_executesql @drop_check;
END;

ALTER TABLE dbo.registration_timetable_cells
    ADD CONSTRAINT ck_registration_timetable_cell_row_index CHECK (row_index BETWEEN 0 AND 47);
