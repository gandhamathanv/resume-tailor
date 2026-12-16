import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { proxy } from "@/proxy";
import { allowedHosts, isHostAllowed } from "./hosts";

afterEach(() => {
  delete process.env.ALLOWED_HOSTS;
  delete process.env.APP_PORT;
});

describe("isHostAllowed", () => {
  it("allows the default local hosts", () => {
    for (const h of ["localhost:3001", "127.0.0.1:3001", "localhost:3000", "127.0.0.1:3000", "LOCALHOST:3001"]) {
      expect(isHostAllowed(h, {})).toBe(true);
    }
  });

  it("rejects foreign, port-less and missing hosts", () => {
    for (const h of ["evil.example:3001", "localhost", "localhost:3001.evil.example", "localhost:9999", "", null, undefined]) {
      expect(isHostAllowed(h, {})).toBe(false);
    }
  });

  it("follows APP_PORT", () => {
    expect(isHostAllowed("localhost:4000", { APP_PORT: "4000" })).toBe(true);
    expect(isHostAllowed("localhost:3001", { APP_PORT: "4000" })).toBe(false);
  });

  it("ALLOWED_HOSTS replaces the defaults", () => {
    const env = { ALLOWED_HOSTS: " tex.local:8080 , Other.Local:1 " };
    expect(allowedHosts(env)).toEqual(["tex.local:8080", "other.local:1"]);
    expect(isHostAllowed("tex.local:8080", env)).toBe(true);
    expect(isHostAllowed("localhost:3001", env)).toBe(false);
  });

  it("an empty ALLOWED_HOSTS falls back to the defaults", () => {
    expect(isHostAllowed("localhost:3001", { ALLOWED_HOSTS: " , " })).toBe(true);
  });
});

describe("proxy", () => {
  const req = (host: string, path = "/history") =>
    new NextRequest(`http://localhost:3001${path}`, { headers: { host } });

  it("returns 421 for a foreign Host on pages, api and actions", () => {
    for (const path of ["/history", "/api/files/x.pdf", "/tailor", "/api/mcp"]) {
      expect(proxy(req("evil.example:3001", path)).status).toBe(421);
    }
  });

  it("passes an allowed Host through", () => {
    const res = proxy(req("localhost:3001"));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });
});
