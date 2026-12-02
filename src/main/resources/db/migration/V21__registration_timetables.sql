CREATE TABLE registration_defaults (
    id INT NOT NULL PRIMARY KEY CHECK (id = 1),
    version INT NOT NULL,
    settings_json NVARCHAR(MAX) NOT NULL CHECK (ISJSON(settings_json) = 1)
);
INSERT INTO registration_defaults (id, version, settings_json)
VALUES (1, 0, N'{"days":[],"rows":[]}');

CREATE TABLE registration_timetables (
    period_id VARCHAR(64) NOT NULL PRIMARY KEY REFERENCES periods(id) ON DELETE CASCADE,
    rows_json NVARCHAR(MAX) NOT NULL CHECK (ISJSON(rows_json) = 1)
);

CREATE TABLE registration_timetable_cells (
    shift_id VARCHAR(64) NOT NULL PRIMARY KEY REFERENCES shifts(id),
    period_id VARCHAR(64) NOT NULL REFERENCES registration_timetables(period_id) ON DELETE CASCADE,
    row_index INT NOT NULL CHECK (row_index BETWEEN 0 AND 11),
    cell_date DATE NOT NULL,
    UNIQUE (period_id, cell_date, row_index)
);

CREATE TABLE availability_shift_choices (
    registration_id VARCHAR(64) NOT NULL REFERENCES availability_registrations(id) ON DELETE CASCADE,
    shift_id VARCHAR(64) NOT NULL REFERENCES registration_timetable_cells(shift_id),
    PRIMARY KEY (registration_id, shift_id)
);
