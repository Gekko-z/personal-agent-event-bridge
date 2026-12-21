ALTER TABLE feishu_delivery ADD COLUMN context_cipher TEXT;
CREATE INDEX IF NOT EXISTS context_recent ON feishu_delivery(sub_id, received) WHERE context_cipher IS NOT NULL;
