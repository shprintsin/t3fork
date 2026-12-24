import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { canMovePaneToWindow, paneWindowIdFromUrl, paneWindowRoute } from "./workspaceWindows";

const target = {
  kind: "server" as const,
  threadRef: scopeThreadRef("env 1" as EnvironmentId, ThreadId.make("thread/1")),
};

describe("pane windows", () => {
  it("routes a thread into a new window and reads the window back from either history", () => {
    const route = paneWindowRoute(target, "w1");
    expect(route).toBe("/env%201/thread%2F1?paneWindow=w1");
    expect(paneWindowIdFromUrl(`http://localhost:5733${route}`)).toBe("w1");
    expect(paneWindowIdFromUrl(`t3code://app/#${route}`)).toBe("w1");
  });

  it("treats a URL without the marker as the main window", () => {
    expect(paneWindowIdFromUrl("http://localhost:5733/env/thread")).toBeNull();
    expect(paneWindowIdFromUrl("t3code://app/#/env/thread?other=1")).toBeNull();
    expect(paneWindowIdFromUrl("not a url")).toBeNull();
  });

  it("moves only saved threads, since drafts live in one window's composer store", () => {
    expect(canMovePaneToWindow(target)).toBe(true);
    expect(canMovePaneToWindow(null)).toBe(false);
    expect(canMovePaneToWindow({ kind: "draft", draftId: "d" } as never)).toBe(false);
  });
});
