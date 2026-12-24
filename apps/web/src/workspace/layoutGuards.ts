import { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Schema from "effect/Schema";

import type { ThreadRouteTarget } from "../threadRoutes";
import {
  isPaneColor,
  type WorkspaceLayout,
  type WorkspaceNode,
  type WorkspaceTab,
} from "./workspaceLayout";

const isThreadRef = Schema.is(ScopedThreadRef);

export function isTarget(value: unknown): value is ThreadRouteTarget | null {
  if (value === null) return true;
  const target = value as ThreadRouteTarget | undefined;
  if (target?.kind === "server") return isThreadRef(target.threadRef);
  return target?.kind === "draft" && typeof target.draftId === "string";
}

export function isNode(value: unknown): value is WorkspaceNode {
  const node = value as WorkspaceNode | null | undefined;
  if (!node || typeof node.id !== "string") return false;
  if (node.kind === "pane") {
    return isTarget(node.target) && (node.color === undefined || isPaneColor(node.color));
  }
  return (
    node.kind === "split" &&
    (node.direction === "row" || node.direction === "column") &&
    typeof node.ratio === "number" &&
    isNode(node.first) &&
    isNode(node.second)
  );
}

export function isIdList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((id: unknown) => typeof id === "string");
}

export function isTab(value: unknown): value is WorkspaceTab {
  const tab = value as WorkspaceTab | null | undefined;
  return (
    typeof tab?.id === "string" &&
    typeof tab.focusedPaneId === "string" &&
    (tab.zoomedPaneId === undefined || typeof tab.zoomedPaneId === "string") &&
    (tab.minimizedPaneIds === undefined || isIdList(tab.minimizedPaneIds)) &&
    (tab.pinnedPaneIds === undefined || isIdList(tab.pinnedPaneIds)) &&
    isNode(tab.root)
  );
}

export function isLayout(value: unknown): value is WorkspaceLayout {
  const layout = value as WorkspaceLayout | null | undefined;
  return (
    Array.isArray(layout?.tabs) &&
    layout.tabs.length > 0 &&
    layout.tabs.every(isTab) &&
    typeof layout.activeTabId === "string"
  );
}
