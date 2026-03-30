const CLIENT_IP_HEADERS = ["cf-connecting-ip", "x-real-ip", "x-forwarded-for"];

const getHeaderValue = (headers, name) => {
  if (!headers || typeof headers !== "object") return "";
  const rawValue = headers[name];
  if (Array.isArray(rawValue)) {
    return rawValue[0] || "";
  }
  return rawValue || "";
};

const normalizeIp = (value) => {
  let candidate = String(value || "").trim();
  if (!candidate) return "";

  if (candidate.includes(",")) {
    candidate = candidate
      .split(",")
      .map((part) => part.trim())
      .find(Boolean) || "";
  }

  if (!candidate) return "";

  if (candidate.startsWith("[") && candidate.includes("]")) {
    candidate = candidate.slice(1, candidate.indexOf("]"));
  }

  if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(candidate)) {
    candidate = candidate.replace(/:\d+$/, "");
  }

  if (candidate.startsWith("::ffff:") && candidate.includes(".")) {
    candidate = candidate.slice(7);
  }

  return candidate;
};

const getClientIpKey = (request = {}) => {
  for (const headerName of CLIENT_IP_HEADERS) {
    const headerValue = normalizeIp(getHeaderValue(request.headers, headerName));
    if (headerValue) {
      return headerValue;
    }
  }

  return (
    normalizeIp(request.ip) ||
    normalizeIp(request.socket?.remoteAddress) ||
    normalizeIp(request.connection?.remoteAddress) ||
    "unknown"
  );
};

const normalizeLoginIdentifier = (value) => String(value || "").trim().toLowerCase();

const getAuthRateLimitKey = (request = {}) => {
  const ipKey = getClientIpKey(request);
  const identifier =
    normalizeLoginIdentifier(request?.body?.email) ||
    normalizeLoginIdentifier(request?.body?.username) ||
    normalizeLoginIdentifier(request?.query?.email);
  const requestTarget = String(request?.originalUrl || request?.baseUrl || request?.path || "");
  const scope = requestTarget.includes("admin-login") ? "admin-login" : "login";

  return identifier ? `${scope}:${ipKey}:${identifier}` : `${scope}:${ipKey}`;
};

module.exports = {
  normalizeIp,
  getClientIpKey,
  normalizeLoginIdentifier,
  getAuthRateLimitKey,
};
