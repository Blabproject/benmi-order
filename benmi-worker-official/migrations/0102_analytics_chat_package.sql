-- Add configurable daily quota per tenant for the AI Analytics Chatbot package.
-- Package entitlement itself is stored in tenant_config.features ('ai_analytics_assistant').
ALTER TABLE tenant_config ADD COLUMN analytics_chat_daily_quota INTEGER NOT NULL DEFAULT 50;
