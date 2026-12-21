CREATE TABLE IF NOT EXISTS feishu_subscription (
 owner TEXT NOT NULL, conversation_id TEXT NOT NULL, id TEXT NOT NULL,
 encrypted TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY (owner, conversation_id)
);
CREATE TABLE IF NOT EXISTS feishu_delivery (
 sub_id TEXT NOT NULL, message_id TEXT NOT NULL, received INTEGER NOT NULL,
 PRIMARY KEY(sub_id, message_id)
);
