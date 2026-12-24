import { CARD_GATEWAY_IMPLEMENTED, isRealGatewayConnected } from "@/lib/finance-extras"

// Fix task 3 + review finding R7: the card option exists only when REAL
// gateway code exists. Until then the one switch (CARD_GATEWAY_IMPLEMENTED)
// is off and every configuration — even a full HTTP gateway address and key
// — stays disabled. Bank details alone (MANUAL, the seed default) never
// enable card payments either.

describe("isRealGatewayConnected", () => {
  it("the card gateway switch is off — no real gateway code exists yet", () => {
    expect(CARD_GATEWAY_IMPLEMENTED).toBe(false)
  })

  it("stays off even with a full HTTP gateway configured in the settings", () => {
    expect(
      isRealGatewayConnected({ provider: "HTTP", gatewayUrl: "https://pay.example.com/v1", apiKey: "k-123" })
    ).toBe(false)
  })

  it("is false for the seed's MANUAL bank-details config", () => {
    expect(isRealGatewayConnected({ provider: "MANUAL" })).toBe(false)
  })

  it("is false when the HTTP provider misses the API key", () => {
    expect(isRealGatewayConnected({ provider: "HTTP", gatewayUrl: "https://pay.example.com/v1" })).toBe(false)
  })

  it("is false when the HTTP provider misses the gateway URL", () => {
    expect(isRealGatewayConnected({ provider: "HTTP", apiKey: "k-123" })).toBe(false)
  })

  it("tolerates missing or malformed configs", () => {
    expect(isRealGatewayConnected({})).toBe(false)
    expect(isRealGatewayConnected(null)).toBe(false)
    expect(isRealGatewayConnected(undefined)).toBe(false)
    expect(isRealGatewayConnected({ provider: "WEIRD", gatewayUrl: "https://x", apiKey: "k" })).toBe(false)
  })
})
