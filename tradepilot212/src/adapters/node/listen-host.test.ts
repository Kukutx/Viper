import { describe, expect, it } from "vitest";
import { listenHost } from "./listen-host.js";

describe("where the Node HTTP server listens", () => {
  it("stays on loopback for a loopback address, listens everywhere for a public one, and HOST decides over both", () => {
    expect(listenHost({}, "http://localhost:8000")).toBe("127.0.0.1");
    expect(listenHost({}, "http://127.0.0.1:8200")).toBe("127.0.0.1");
    expect(listenHost({}, "http://[::1]:8000")).toBe("::1");
    expect(listenHost({}, "https://tradepilot.example.com")).toBe("0.0.0.0");
    // The Docker image sets HOST=0.0.0.0, which a published port needs.
    expect(listenHost({ HOST: "0.0.0.0" }, "http://localhost:8000")).toBe("0.0.0.0");
    expect(listenHost({ HOST: " 127.0.0.1 " }, "https://tradepilot.example.com")).toBe("127.0.0.1");
    expect(listenHost({ HOST: "" }, "http://localhost:8000")).toBe("127.0.0.1");
  });
});
