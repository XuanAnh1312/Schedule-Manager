-- Existing JWTs without session metadata require a fresh login after deployment.
ALTER TABLE users ADD token_version INT NOT NULL CONSTRAINT df_users_token_version DEFAULT 0;
CREATE TABLE revoked_tokens (
    token_id VARCHAR(36) NOT NULL PRIMARY KEY,
    expires_at DATETIME2 NOT NULL
);
CREATE INDEX ix_revoked_tokens_expiry ON revoked_tokens(expires_at);
