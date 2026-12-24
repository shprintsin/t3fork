import { useAtomValue } from "@effect/atom-react";
import { refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import { collectLimitAccounts, type LimitAccount } from "@t3tools/shared/usageLimits";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { CheckIcon } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";

import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { providerClients } from "../settings/providerDriverMeta";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";

const SELECTED_ACCOUNT_KEY = "t3fork:sidebar-usage-account";
const REFRESH_INTERVAL_MS = 5 * 60_000;

function readSelectedAccount(): string | null {
  try {
    return localStorage.getItem(SELECTED_ACCOUNT_KEY);
  } catch {
    return null;
  }
}

function writeSelectedAccount(key: string) {
  try {
    localStorage.setItem(SELECTED_ACCOUNT_KEY, key);
  } catch {
    // The choice only lasts for this session when storage is blocked.
  }
}

/** The window closest to running out, which is the one that blocks the account first. */
function tightestWindow(account: LimitAccount): ServerProviderUsageWindow | null {
  return account.limits.windows.reduce<ServerProviderUsageWindow | null>(
    (tightest, window) =>
      tightest === null || window.usedPercent > tightest.usedPercent ? window : tightest,
    null,
  );
}

function accountLabel(account: LimitAccount): string {
  return (
    account.displayName ??
    account.email ??
    providerClients.get(account.driver)?.label ??
    String(account.driver)
  );
}

function usedTone(usedPercent: number) {
  if (usedPercent >= 90) return "text-error-foreground";
  if (usedPercent >= 80) return "text-warning-foreground";
  return null;
}

function Percent({ window }: { readonly window: ServerProviderUsageWindow }) {
  const used = Math.round(window.usedPercent);
  return <span className={cn("tabular-nums", usedTone(used))}>{used}%</span>;
}

/** The selected account's usage as one number; the menu lists every account and switches it. */
export function SidebarUsageMeter() {
  const gt = useGT();
  const navigate = useNavigate();
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const [selectedKey, setSelectedKey] = useState(readSelectedAccount);
  const accounts = collectLimitAccounts(presentations).filter(
    (account) => account.limits.windows.length > 0,
  );

  const refresh = useEffectEvent(() => {
    for (const [environmentId, presentation] of presentations) {
      if (presentation.connection.phase !== "connected" || presentation.serverConfig === null) {
        continue;
      }
      void refreshUsageLimits(
        environmentId,
        () => refreshProviders({ environmentId, input: { limitsOnly: true } }),
        true,
      );
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls provider limits from the server, which does not push them on its own
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  const selected = accounts.find((account) => account.key === selectedKey) ?? accounts[0];
  if (!selected) return null;
  const selectedWindow = tightestWindow(selected);
  if (!selectedWindow) return null;

  return (
    <SidebarMenuItem className="shrink-0">
      <Popover onOpenChange={(open) => open && refresh()}>
        <PopoverTrigger
          aria-label={gt`Usage of ${{ account: accountLabel(selected) }}`}
          render={<SidebarMenuButton size="sm" />}
        >
          <Percent window={selectedWindow} />
        </PopoverTrigger>
        <PopoverPopup side="top" align="start" className="w-72">
          <div className="flex flex-col gap-1">
            {accounts.map((account) => (
              <button
                key={account.key}
                type="button"
                onClick={() => {
                  setSelectedKey(account.key);
                  writeSelectedAccount(account.key);
                }}
                className="flex flex-col gap-0.5 px-2 py-1.5 text-left hover:bg-accent"
              >
                <span className="flex items-center gap-1.5 text-sm">
                  <span className="min-w-0 flex-1 truncate">{accountLabel(account)}</span>
                  {account.key === selected.key ? (
                    <CheckIcon aria-hidden className="size-3.5 shrink-0 text-primary" />
                  ) : null}
                </span>
                {account.limits.windows.map((window) => (
                  <span
                    key={window.id}
                    className="flex justify-between gap-3 text-xs text-muted-foreground"
                  >
                    <span className="truncate">{window.label}</span>
                    <Percent window={window} />
                  </span>
                ))}
              </button>
            ))}
            <button
              type="button"
              onClick={() => void navigate({ to: "/usage" })}
              className="mt-1 border-t px-2 pt-2 pb-1 text-left text-xs text-muted-foreground hover:text-foreground"
            >
              <T>Open usage</T>
            </button>
          </div>
        </PopoverPopup>
      </Popover>
    </SidebarMenuItem>
  );
}
