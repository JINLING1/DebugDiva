-- 接口限流计数。key 只包含路由名、时间窗口和 IP 的带密钥哈希，不保存原始 IP 或任何请求内容。
CREATE TABLE IF NOT EXISTS rate_limits (
	key TEXT PRIMARY KEY,
	count INTEGER NOT NULL,
	expires_at INTEGER NOT NULL
) WITHOUT ROWID;

-- 清理过期计数时使用，避免扫描整张表
CREATE INDEX IF NOT EXISTS rate_limits_expires_at ON rate_limits (expires_at);
