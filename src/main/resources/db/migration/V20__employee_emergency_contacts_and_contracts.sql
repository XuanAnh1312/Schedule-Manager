CREATE TABLE employee_emergency_contacts (
    employee_id VARCHAR(64) NOT NULL PRIMARY KEY REFERENCES users(id),
    contact_name NVARCHAR(100) NOT NULL,
    relationship NVARCHAR(60) NOT NULL,
    phone NVARCHAR(30) NOT NULL,
    version INT NOT NULL CHECK (version > 0)
);

CREATE TABLE employee_contracts (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    employee_id VARCHAR(64) NOT NULL REFERENCES users(id),
    contract_number NVARCHAR(60) NOT NULL,
    contract_type NVARCHAR(80) NOT NULL,
    starts_on DATE NOT NULL,
    ends_on DATE NULL,
    terminated_on DATE NULL,
    version INT NOT NULL CHECK (version > 0),
    CONSTRAINT uq_employee_contract_number UNIQUE (employee_id, contract_number),
    CONSTRAINT ck_employee_contract_dates CHECK (
        (ends_on IS NULL OR ends_on >= starts_on) AND
        (terminated_on IS NULL OR (terminated_on >= starts_on AND (ends_on IS NULL OR terminated_on <= ends_on)))
    )
);
CREATE INDEX ix_employee_contract_dates ON employee_contracts(employee_id, starts_on);
