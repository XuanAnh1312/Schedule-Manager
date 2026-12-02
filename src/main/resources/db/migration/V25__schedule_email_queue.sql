CREATE TABLE schedule_email_queue (
    id BIGINT IDENTITY PRIMARY KEY,
    event_key VARCHAR(200) NOT NULL,
    recipient NVARCHAR(254) NOT NULL,
    subject NVARCHAR(250) NOT NULL,
    html NVARCHAR(MAX) NOT NULL,
    next_attempt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    sent_at DATETIME2 NULL,
    UNIQUE(event_key, recipient)
);
CREATE INDEX ix_schedule_email_pending ON schedule_email_queue(next_attempt,id) WHERE sent_at IS NULL;
