import { isRealGatewayConnected } from "@/lib/finance-extras"

// Fix task 3: the card option exists only with a REAL gateway connected —
// HTTP provider plus gateway URL plus API key. Bank details alone (MANUAL,
// the seed default) never enable card payments.

describe("isRealGatewayConnected", () => {
  it("is false for the seed's MANUAL bank-details config", () => {
    expect(isRealGatewayConnected({ provider: "MANUAL" })).toBe(false)
  })

  it("is false when the HTTP provider misses the API key", () => {
    expect(isRealGatewayConnected({ provider: "HTTP", gatewayUrl: "https://pay.example.com/v1" })).toBe(false)
  })

  it("is false when the HTTP provider misses the gateway URL", () => {
    expect(isRealGatewayConnected({ provider: "HTTP", apiKey: "k-123" })).toBe(false)
  })

  it("is true only for a full HTTP gateway", () => {
    expect(
      isRealGatewayConnected({ provider: "HTTP", gatewayUrl: "https://pay.example.com/v1", apiKey: "k-123" })
    ).toBe(true)
  })

  it("tolerates missing or malformed configs", () => {
    expect(isRealGatewayConnected({})).toBe(false)
    expect(isRealGatewayConnected(null)).toBe(false)
    expect(isRealGatewayConnected(undefined)).toBe(false)
    expect(isRealGatewayConnected({ provider: "WEIRD", gatewayUrl: "https://x", apiKey: "k" })).toBe(false)
  })
})
