const {
  normalizeIp,
  getClientIpKey,
} = require("../service/requestIdentityService");

describe("requestIdentityService", () => {
  test("normalizeIp keeps the first forwarded address and trims IPv4 ports", () => {
    expect(normalizeIp("203.0.113.10:52340")).toBe("203.0.113.10");
    expect(normalizeIp("203.0.113.10, 198.51.100.7")).toBe("203.0.113.10");
  });

  test("normalizeIp unwraps bracketed IPv6 and IPv4-mapped addresses", () => {
    expect(normalizeIp("[2001:db8::10]:443")).toBe("2001:db8::10");
    expect(normalizeIp("::ffff:192.0.2.44")).toBe("192.0.2.44");
  });

  test("getClientIpKey prefers forwarded headers before falling back to request.ip", () => {
    expect(
      getClientIpKey({
        headers: {
          "x-forwarded-for": "198.51.100.22, 10.0.0.4",
        },
        ip: "10.0.0.4",
      })
    ).toBe("198.51.100.22");

    expect(
      getClientIpKey({
        headers: {},
        ip: "::ffff:127.0.0.1",
      })
    ).toBe("127.0.0.1");
  });
});
