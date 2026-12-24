import { useAtomValue } from "@effect/atom-react";
import {
  connectionErrorText,
  connectionStatusTitle,
  type EnvironmentConnectionPhase,
} from "@t3tools/client-runtime/connection";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { HostResourcesSnapshot } from "@t3tools/contracts/resourceTelemetry";
import { T, useGT, useMessages } from "gt-react";
import { type ReactNode, useState } from "react";

import { percentOf, summarizeHostStorage } from "@t3tools/client-runtime/host-storage";
import {
  ConnectionStatusDot,
  connectionPhaseDotClassName,
} from "../components/ConnectionStatusDot";
import {
  ConnectionDiagnosisPanel,
  ConnectionDiagnosisSummary,
  useConnectionDiagnosis,
} from "../components/settings/ConnectionDiagnosisDetails";
import { Button } from "../components/ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../components/ui/popover";
import { environmentCatalog } from "../connection/catalog";
import { useNowMinute } from "../hooks/useNowMinute";
import { useClientSettings } from "../hooks/useSettings";
import { formatBytes } from "../lib/formatBytes";
import { useQuietThreadShells } from "../state/entities";
import {
  type EnvironmentPresentation,
  useEnvironments,
  usePrimaryEnvironmentId,
} from "../state/environments";
import { environmentPresentations } from "../state/presentation";
import { useAtomCommand } from "../state/use-atom-command";
import { formatElapsedDurationLabel } from "@t3tools/client-runtime/relative-time";
import { formatDayAwareTimestamp } from "../timestampFormat";
import { connectionSinceAtom, hostLoadAtom, unhealthyEnvironments } from "./remoteHealthState";

function usePhaseLabel(phase: EnvironmentConnectionPhase): string {
  const gt = useGT();
  switch (phase) {
    case "connected":
      return gt`online`;
    case "connecting":
      return gt`connecting`;
    case "reconnecting":
      return gt`reconnecting`;
    default:
      return gt`offline`;
  }
}

const usedMemory = (load: HostResourcesSnapshot) =>
  load.totalMemoryBytes - load.availableMemoryBytes;

/** One chip per machine: its connection, its load, and a popover that explains both. */
export function RemoteHealthStrip() {
  const gt = useGT();
  const environments = useEnvironments().environments.filter(({ entry }) => entry.enabled);
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const only = environments.length === 1 ? environments[0]! : null;
  const quiet =
    only?.environmentId === primaryEnvironmentId && only?.connection.phase === "connected";
  if (environments.length === 0) return null;
  return (
    <div
      role="group"
      aria-label={gt`Machines`}
      className="flex min-w-0 flex-wrap items-center gap-1 font-mono text-2xs"
    >
      {environments.map((environment) => (
        <MachineChip
          key={environment.environmentId}
          environment={environment}
          showLoad={!quiet && environment.connection.phase === "connected"}
        />
      ))}
    </div>
  );
}

function MachineChip({
  environment,
  showLoad,
}: {
  readonly environment: EnvironmentPresentation;
  readonly showLoad: boolean;
}) {
  const { phase } = environment.connection;
  const phaseLabel = usePhaseLabel(phase);
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            className="flex h-6 min-w-0 cursor-pointer items-center gap-1.5 border border-border px-1.5 text-muted-foreground outline-none hover:bg-accent/60 hover:text-foreground focus-visible:border-ring data-popup-open:bg-accent"
          />
        }
      >
        <ConnectionStatusDot dotClassName={connectionPhaseDotClassName(phase)} />
        <span className="max-w-40 truncate text-foreground">{environment.label}</span>
        <span className={phase === "connected" ? "sr-only" : undefined}>{phaseLabel}</span>
        {showLoad ? <ChipLoad environmentId={environment.environmentId} /> : null}
      </PopoverTrigger>
      <PopoverPopup align="start" padding="compact" width="md">
        <MachineDetails environment={environment} />
      </PopoverPopup>
    </Popover>
  );
}

function ChipLoad({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const load = useAtomValue(hostLoadAtom(environmentId));
  if (load === null) return null;
  return (
    <span className="flex shrink-0 gap-1.5 tabular-nums">
      {load.cpuUtilization === null ? null : (
        <span>{gt`cpu ${{ percent: percentOf(load.cpuUtilization) }}%`}</span>
      )}
      {load.totalMemoryBytes > 0 ? (
        <span>{gt`mem ${{ percent: percentOf(usedMemory(load) / load.totalMemoryBytes) }}%`}</span>
      ) : null}
    </span>
  );
}

function MachineDetails({ environment }: { readonly environment: EnvironmentPresentation }) {
  const m = useMessages();
  const gt = useGT();
  const { environmentId, connection } = environment;
  const retryNow = useAtomCommand(environmentCatalog.retryNow);
  const { diagnosis, state } = useConnectionDiagnosis(environment);
  const [expanded, setExpanded] = useState(false);
  const online = connection.phase === "connected";
  const error = connectionErrorText(connection, m);
  return (
    <div className="flex flex-col gap-2 font-mono text-xs">
      <div className="flex items-baseline justify-between gap-3">
        <PopoverTitle>
          <span className="wrap-anywhere">{environment.label}</span>
        </PopoverTitle>
        <span className="shrink-0 text-muted-foreground">
          {connectionStatusTitle(connection, m)}
        </span>
      </div>
      {diagnosis !== null ? (
        <ConnectionDiagnosisSummary
          diagnosis={diagnosis}
          retryAt={state.retryAt}
          attempt={state.attempt}
          expanded={expanded}
          onToggle={() => setExpanded(!expanded)}
        />
      ) : null}
      {error !== null && error !== diagnosis?.headline ? (
        <p className="wrap-anywhere text-muted-foreground">{error}</p>
      ) : null}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-0.5 tabular-nums">
        <SinceRow environmentId={environmentId} />
        {online ? <OnlineRows environmentId={environmentId} /> : null}
      </dl>
      {diagnosis !== null && expanded ? (
        <ConnectionDiagnosisPanel
          hostLabel={environment.label}
          diagnosis={diagnosis}
          onRetry={() => void retryNow(environmentId)}
          reloadsToRetry={environment.connection.signInMissing === true}
          onAddRoute={null}
        />
      ) : (
        <div>
          <Button
            size="xs"
            variant="outline"
            title={
              online ? gt`Checks the connection and replaces it if it does not answer.` : undefined
            }
            onClick={() => void retryNow(environmentId)}
          >
            <T>Reconnect now</T>
          </Button>
        </div>
      )}
    </div>
  );
}

function Row({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-end">{children}</dd>
    </>
  );
}

function SinceRow({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const at = useAtomValue(connectionSinceAtom).get(environmentId)?.at;
  if (at === undefined) return null;
  const since = new Date(at).toISOString();
  return (
    <Row label={gt({ context: "when a machine connected or stopped answering" })`Since`}>
      {formatDayAwareTimestamp(since, timestampFormat, now, undefined, m)}{" "}
      <span className="text-muted-foreground">({formatElapsedDurationLabel(since, now, m)})</span>
    </Row>
  );
}

function OnlineRows({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const load = useAtomValue(hostLoadAtom(environmentId));
  const storage = load === null ? null : summarizeHostStorage(load)?.primary;
  const working = useQuietThreadShells(true).filter(
    (shell) =>
      shell.environmentId === environmentId &&
      shell.archivedAt === null &&
      resolveThreadListStatus(shell) === "working",
  ).length;
  return (
    <>
      {load !== null && load.cpuUtilization !== null ? (
        <Row label={gt({ context: "machine load row label" })`CPU`}>
          {percentOf(load.cpuUtilization)}%
        </Row>
      ) : null}
      {load !== null && load.totalMemoryBytes > 0 ? (
        <Row label={gt({ context: "machine load row label" })`Memory`}>
          {formatBytes(usedMemory(load))} / {formatBytes(load.totalMemoryBytes)}
        </Row>
      ) : null}
      {storage ? (
        <Row label={gt({ context: "machine load row label" })`Disk`}>
          {formatBytes(storage.usedBytes)} / {formatBytes(storage.totalBytes)}
        </Row>
      ) : null}
      <Row label={gt`Sessions working`}>{working}</Row>
    </>
  );
}

/** The status bar's one line about machines: nothing while every one of them answers. */
export function RemoteHealthDot() {
  const gt = useGT();
  const unhealthy = useAtomValue(environmentPresentations.presentationsAtom, unhealthyEnvironments);
  const first = unhealthy[0];
  const phaseLabel = usePhaseLabel(first?.connection.phase ?? "connected");
  if (first === undefined) return null;
  return (
    <span className="flex min-w-0 items-center gap-1">
      <ConnectionStatusDot dotClassName={connectionPhaseDotClassName(first.connection.phase)} />
      <span className="truncate text-foreground">
        {unhealthy.length === 1
          ? `${first.entry.target.label} ${phaseLabel}`
          : gt`${{ count: unhealthy.length }} machines not answering`}
      </span>
    </span>
  );
}
