import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentPresentation } from "@t3tools/client-runtime/connection";
import { projectEnvironmentConnectionSummary } from "@t3tools/client-runtime/state/presentation";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { HostResourcesSnapshot } from "@t3tools/contracts/resourceTelemetry";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import { shallow } from "zustand/shallow";

import { connectionAtomRuntime } from "../connection/runtime";
import { environmentPresentations } from "../state/presentation";

const LOAD_INTERVAL_MS = 30_000;

interface ConnectionSince {
  readonly online: boolean;
  readonly at: number;
}

/** When each environment last went online or stopped answering, as this window saw it. */
export const connectionSinceAtom = Atom.make((get) => {
  const previous = Option.getOrNull(get.self<ReadonlyMap<EnvironmentId, ConnectionSince>>());
  const next = new Map<EnvironmentId, ConnectionSince>();
  for (const [environmentId, { connection }] of get(environmentPresentations.presentationsAtom)) {
    const online = connection.phase === "connected";
    const before = previous?.get(environmentId);
    next.set(environmentId, before?.online === online ? before : { online, at: Date.now() });
  }
  return previous !== null && shallow(previous, next) ? previous : next;
}).pipe(Atom.keepAlive, Atom.withLabel("web-remote-health-since"));

const documentVisibleAtom = Atom.make((get) => {
  const read = () => document.visibilityState !== "hidden";
  const update = () => get.setSelf(read());
  document.addEventListener("visibilitychange", update);
  get.addFinalizer(() => document.removeEventListener("visibilitychange", update));
  return read();
}).pipe(Atom.withLabel("web-remote-health-document-visible"));

// The cache outlives a hidden page, so returning to it asks again only once a sample is old.
const hostResources = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "environment-data:server:remote-health-resources",
  tag: WS_METHODS.serverGetHostResources,
  staleTimeMs: LOAD_INTERVAL_MS,
  refreshIntervalMs: LOAD_INTERVAL_MS,
  idleTtlMs: 2 * LOAD_INTERVAL_MS,
});

/** Null while offline, before a sample of this connection, or when this client may not read it. */
export const hostLoadAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get): HostResourcesSnapshot | null => {
    const since = get(connectionSinceAtom).get(environmentId);
    if (since?.online !== true) return null;
    if (!get(documentVisibleAtom)) {
      return Option.getOrNull(get.self<HostResourcesSnapshot | null>());
    }
    const result = get(hostResources({ environmentId, input: {} }));
    return result._tag === "Success" && result.timestamp >= since.at ? result.value : null;
  }).pipe(Atom.withLabel(`web-remote-health-load:${environmentId}`)),
);

/** Enabled environments that stopped answering, without machines that are expected to be off. */
export function unhealthyEnvironments(
  presentations: ReadonlyMap<EnvironmentId, EnvironmentPresentation>,
): ReadonlyArray<EnvironmentPresentation> {
  const anyOnline = [...presentations.values()].some(
    ({ connection }) => connection.phase === "connected",
  );
  return [...presentations].flatMap(([environmentId, environment]) => {
    const { phase } = environment.connection;
    if (!environment.entry.enabled) return [];
    if (phase === "connected" || phase === "connecting" || phase === "available") return [];
    const { isExpectedOffline } = projectEnvironmentConnectionSummary(environmentId, environment);
    return anyOnline && isExpectedOffline ? [] : [environment];
  });
}
