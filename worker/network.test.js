import { describe, expect, it, vi } from "vitest";
import { createPreferredAddressLookup } from "./network.mjs";

describe("worker DNS address selection", () => {
  it("uses only IPv4 answers when IPv4 and IPv6 are both available", () => {
    const dnsLookup = vi.fn((_hostname, _options, callback) => callback(null, [
      { address: "2001:db8::1", family: 6 },
      { address: "192.0.2.10", family: 4 },
      { address: "192.0.2.11", family: 4 },
    ]));
    const lookup = createPreferredAddressLookup(dnsLookup);

    lookup("public-api.example", { all: true }, (error, addresses) => {
      expect(error).toBeNull();
      expect(addresses).toEqual([
        { address: "192.0.2.10", family: 4 },
        { address: "192.0.2.11", family: 4 },
      ]);
    });
  });

  it("uses IPv6 when the resolver has no IPv4 answer", () => {
    const dnsLookup = vi.fn((_hostname, _options, callback) => callback(null, [
      { address: "2001:db8::1", family: 6 },
    ]));
    const lookup = createPreferredAddressLookup(dnsLookup);

    lookup("public-api.example", { all: true }, (error, addresses) => {
      expect(error).toBeNull();
      expect(addresses).toEqual([{ address: "2001:db8::1", family: 6 }]);
    });
  });
});
